import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import * as components from 'vuetify/components'

const {apiIngredientParserPostCreateMock, apiFoodListMock, createObjectMock} = vi.hoisted(() => ({
    apiIngredientParserPostCreateMock: vi.fn().mockResolvedValue({ingredient: null}),
    apiFoodListMock: vi.fn(),
    createObjectMock: vi.fn(),
}))
// filled by the tests that need shopping lists
const {shoppingLists, addError} = vi.hoisted(() => ({shoppingLists: [] as {id: number, name: string}[], addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError})}))
vi.mock('@/openapi', async (imp) => ({
    ...(await imp<any>()),
    ApiApi: class {
        apiIngredientParserPostCreate = apiIngredientParserPostCreateMock
        apiFoodList = apiFoodListMock
    },
}))
vi.mock('@/stores/ShoppingStore', () => ({
    useShoppingStore: () => ({shoppingLists, createObject: createObjectMock}),
}))
vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({value: false}),
}))

import ShoppingListEntryInput from '@/components/inputs/ShoppingListEntryInput.vue'
import {createTestRouter} from '@/__tests__/testRouter'

function mountPlugins(autocomplete = false) {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            // false: manual free-text mode (v-text-field); true: autocomplete mode (v-combobox)
            store.deviceSettings = {shopping_input_autocomplete: autocomplete, shopping_selected_shopping_lists: []} as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createTestRouter()
    return [pinia, i18n, router]
}

function mountInput(autocomplete = false) {
    return mount(ShoppingListEntryInput, {
        global: {plugins: mountPlugins(autocomplete)},
    })
}

// the search is debounced with setTimeout: faking it lets a test step past the delay instead of sleeping through it
beforeEach(() => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']})
})
afterEach(() => {
    vi.useRealTimers()
})

describe('ShoppingListEntryInput manual text input (#12)', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        apiIngredientParserPostCreateMock.mockClear()
    })

    // The text-field's Enter handler and its append button both called addIngredient() with
    // zero arguments (it requires amount/unit/food) instead of parseIngredient(), which reads
    // the typed text and parses it first - so submitting free text silently created a garbage
    // entry (NaN amount, no food/unit) instead of parsing what was typed.
    it('pressing Enter in the text field parses the typed text via the ingredient parser', async () => {
        const wrapper = mountInput()
        const field = wrapper.find('input')
        await field.setValue('2 cups flour')
        await field.trigger('keyup.enter')

        expect(apiIngredientParserPostCreateMock).toHaveBeenCalledWith({ingredientParserRequest: {ingredient: '2 cups flour'}})
    })

    it('clicking the append add button parses the typed text via the ingredient parser', async () => {
        const wrapper = mountInput()
        const field = wrapper.find('input')
        await field.setValue('3 eggs')
        await wrapper.find('button').trigger('click')

        expect(apiIngredientParserPostCreateMock).toHaveBeenCalledWith({ingredientParserRequest: {ingredient: '3 eggs'}})
    })

    it('shows a tick after adding an entry, then goes back to the add icon', async () => {
        apiIngredientParserPostCreateMock.mockResolvedValueOnce({ingredient: {amount: 2, unit: null, food: {id: 1, name: 'flour'}}})
        createObjectMock.mockResolvedValue({})
        const wrapper = mountInput()
        const field = wrapper.find('input')
        await field.setValue('2 flour')
        await field.trigger('keyup.enter')
        await flushPromises()
        expect(wrapper.find('button i').classes()).toContain('fa-check')

        await vi.advanceTimersByTimeAsync(1000)

        expect(wrapper.find('button i').classes()).toContain('fa-plus')
    })
})

describe('ShoppingListEntryInput amount of the typed text', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        apiIngredientParserPostCreateMock.mockClear()
        createObjectMock.mockReset().mockResolvedValue({})
    })

    async function submit(amount: number) {
        apiIngredientParserPostCreateMock.mockResolvedValueOnce({ingredient: {amount, unit: null, food: {id: 1, name: 'flour'}}})
        const field = mountInput().find('input')
        await field.setValue('flour')
        await field.trigger('keyup.enter')
        await flushPromises()
    }

    it('keeps a typed amount below one', async () => {
        await submit(0.5)

        expect(createObjectMock).toHaveBeenCalledWith(expect.objectContaining({amount: 0.5}), true)
    })

    // the parser answers 0 for text without a number
    it.each([0, -2])('adds one when the parser answers %s', async (amount) => {
        await submit(amount)

        expect(createObjectMock).toHaveBeenCalledWith(expect.objectContaining({amount: 1}), true)
    })
})

describe('ShoppingListEntryInput autocomplete mode', () => {
    const FLOUR = {id: 1, name: 'Flour'}

    function field(wrapper: ReturnType<typeof mountInput>) {
        return wrapper.findComponent({name: 'VAutocomplete'})
    }

    async function type(wrapper: ReturnType<typeof mountInput>, text: string) {
        const input = wrapper.find('input')
        await input.trigger('focus')
        await input.setValue(text)
        return input
    }

    beforeEach(() => {
        setActivePinia(createPinia())
        apiIngredientParserPostCreateMock.mockClear()
        apiFoodListMock.mockReset().mockResolvedValue({results: [FLOUR, {id: 2, name: 'Flax'}]})
        createObjectMock.mockReset().mockResolvedValue({})
    })

    it('renders a Vuetify autocomplete, not the vueform multiselect', () => {
        const wrapper = mountInput(true)
        expect(field(wrapper).exists()).toBe(true)
        expect(wrapper.find('.multiselect').exists()).toBe(false)
        // one field only: the plain text field of the other mode is not rendered beside it
        expect(wrapper.findAll('input[type="text"]')).toHaveLength(1)
        expect(field(wrapper).props('itemTitle')).toBe('name')
    })

    it('searches foods for the typed text after a short pause', async () => {
        const wrapper = mountInput(true)
        field(wrapper).vm.$emit('update:search', 'flo')
        await vi.advanceTimersByTimeAsync(350)
        expect(apiFoodListMock).toHaveBeenCalledWith({query: 'flo', page: 1, pageSize: 25})
    })

    it('picking a food adds a shopping list entry for it straight away and clears the field', async () => {
        const wrapper = mountInput(true)
        await type(wrapper, 'flou')
        field(wrapper).vm.$emit('update:modelValue', FLOUR)
        await wrapper.vm.$nextTick()
        expect(createObjectMock).toHaveBeenCalledWith(expect.objectContaining({amount: 1, unit: null, food: FLOUR}), true)
        expect(apiIngredientParserPostCreateMock).not.toHaveBeenCalled()
        expect(field(wrapper).props('search')).toBe('')
    })

    it('the field stays empty after a pick and no further food search starts', async () => {
        const wrapper = mountInput(true)
        await type(wrapper, 'flou')
        apiFoodListMock.mockClear()
        field(wrapper).vm.$emit('update:modelValue', FLOUR)
        field(wrapper).vm.$emit('update:search', '') // what Vuetify does right after a selection while a selection slot is present
        await vi.advanceTimersByTimeAsync(350)
        expect(field(wrapper).props('search')).toBe('')
        expect(apiFoodListMock).not.toHaveBeenCalled()
    })

    it('typing letter by letter submits nothing until Enter is pressed', async () => {
        const wrapper = mountInput(true)
        for (const text of ['f', 'fl', 'flo', 'flou']) {
            await type(wrapper, text)
        }
        await wrapper.vm.$nextTick()
        expect(apiIngredientParserPostCreateMock).not.toHaveBeenCalled()
        expect(createObjectMock).not.toHaveBeenCalled()
    })

    it('free text goes to the ingredient parser when Enter is pressed (it never creates a food)', async () => {
        const wrapper = mountInput(true)
        const input = await type(wrapper, '2 cups flour')
        await input.trigger('keydown', {key: 'Enter'})
        await wrapper.vm.$nextTick()
        expect(apiIngredientParserPostCreateMock).toHaveBeenCalledTimes(1)
        expect(apiIngredientParserPostCreateMock).toHaveBeenCalledWith({ingredientParserRequest: {ingredient: '2 cups flour'}})
        expect(createObjectMock).not.toHaveBeenCalled()
    })

    // The parser can answer without an ingredient (the mock's default); the field's spinner used to stay on after that.
    it('stops the loading spinner when the parser finds no ingredient in the typed text', async () => {
        const wrapper = mountInput(true)
        const input = await type(wrapper, 'hmm')
        await input.trigger('keydown', {key: 'Enter'})
        await flushPromises()
        expect(apiIngredientParserPostCreateMock).toHaveBeenCalledTimes(1)
        expect(field(wrapper).props('loading')).toBe(false)
    })

    it('Enter on an empty field does nothing', async () => {
        const wrapper = mountInput(true)
        await wrapper.find('input').trigger('keydown', {key: 'Enter'})
        await wrapper.vm.$nextTick()
        expect(apiIngredientParserPostCreateMock).not.toHaveBeenCalled()
        expect(createObjectMock).not.toHaveBeenCalled()
    })

    // Real Vuetify, no simulated events: what the field does when a suggestion is actually clicked and when Enter is
    // actually pressed with suggestions showing.
    describe('with the real Vuetify field', () => {
        async function withSuggestions() {
            const wrapper = mount(ShoppingListEntryInput, {
                attachTo: document.body,
                global: {plugins: mountPlugins(true)},
            })
            const input = wrapper.find('input')
            await input.trigger('focus')
            await input.setValue('flo')
            await vi.advanceTimersByTimeAsync(350)
            await flushPromises()
            return {wrapper, input}
        }

        it('clicking a suggestion adds that food once, leaves the field empty and searches nothing more', async () => {
            const {wrapper, input} = await withSuggestions()
            apiFoodListMock.mockClear()
            await wrapper.find('.v-field').trigger('click')
            await flushPromises()
            const row = [...document.body.querySelectorAll('.v-list-item')].find(r => r.textContent?.includes('Flour')) as HTMLElement
            expect(row).toBeTruthy()
            row.click()
            await vi.advanceTimersByTimeAsync(350)
            await flushPromises()
            expect(createObjectMock).toHaveBeenCalledTimes(1)
            expect(createObjectMock).toHaveBeenCalledWith(expect.objectContaining({amount: 1, food: expect.objectContaining({id: 1})}), true)
            expect((input.element as HTMLInputElement).value).toBe('')
            expect(apiFoodListMock).not.toHaveBeenCalled()
            wrapper.unmount()
        })

        it('after Enter the old matches are dropped: nothing is searched or shown until the field is focused again', async () => {
            const {wrapper, input} = await withSuggestions()
            apiFoodListMock.mockClear()
            await input.trigger('keydown', {key: 'Enter'})
            await vi.advanceTimersByTimeAsync(350)
            await flushPromises()
            expect(apiFoodListMock).not.toHaveBeenCalled()
            expect(document.body.querySelectorAll('.v-overlay--active .v-list-item')).toHaveLength(0)
            await input.trigger('focus')
            await flushPromises()
            expect(apiFoodListMock.mock.calls.map(c => c[0].query)).toEqual([''])
            wrapper.unmount()
        })

        it('clicking the field again after Enter, while it is still focused, loads the unfiltered list', async () => {
            const {wrapper, input} = await withSuggestions()
            ;(input.element as HTMLInputElement).focus() // really focused, so a click does not fire another focus event
            await input.trigger('keydown', {key: 'Enter'})
            await vi.advanceTimersByTimeAsync(350)
            await flushPromises()
            apiFoodListMock.mockClear()
            await wrapper.find('.v-field').trigger('click')
            await flushPromises()
            expect(apiFoodListMock.mock.calls.map(c => c[0].query)).toEqual([''])
            wrapper.unmount()
        })

        it('a first click on the field (focus, then click) loads the unfiltered list once', async () => {
            const wrapper = mount(ShoppingListEntryInput, {attachTo: document.body, global: {plugins: mountPlugins(true)}})
            apiFoodListMock.mockClear()
            ;(wrapper.find('input').element as HTMLInputElement).focus()
            await wrapper.find('.v-field').trigger('click')
            await flushPromises()
            expect(apiFoodListMock.mock.calls.map(c => c[0].query)).toEqual([''])
            wrapper.unmount()
        })

        it('a search still in flight when Enter is pressed does not bring the old matches back', async () => {
            const {wrapper, input} = await withSuggestions()
            let finish: (value: any) => void = () => {}
            apiFoodListMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
            await input.setValue('flou')
            await vi.advanceTimersByTimeAsync(350)
            await input.trigger('keydown', {key: 'Enter'})
            finish({results: [FLOUR]})
            await flushPromises()
            expect(document.body.querySelectorAll('.v-overlay--active .v-list-item')).toHaveLength(0)
            wrapper.unmount()
        })

        it('Enter with suggestions showing sends the typed text to the parser and picks no food', async () => {
            const {wrapper, input} = await withSuggestions()
            await input.trigger('keydown', {key: 'Enter'})
            await flushPromises()
            expect(apiIngredientParserPostCreateMock).toHaveBeenCalledTimes(1)
            expect(apiIngredientParserPostCreateMock).toHaveBeenCalledWith({ingredientParserRequest: {ingredient: 'flo'}})
            expect(createObjectMock).not.toHaveBeenCalled()
            wrapper.unmount()
        })
    })
})

describe('ShoppingListEntryInput the entry it adds', () => {
    const CUP = {id: 3, name: 'cup'}
    const FLOUR = {id: 1, name: 'Flour'}

    beforeEach(() => {
        setActivePinia(createPinia())
        shoppingLists.length = 0
        addError.mockReset()
        apiIngredientParserPostCreateMock.mockReset().mockResolvedValue({ingredient: {amount: 3, unit: CUP, food: FLOUR}})
        createObjectMock.mockReset().mockResolvedValue({})
    })
    afterEach(() => {
        shoppingLists.length = 0
    })

    async function submit(props: Record<string, unknown> = {}, selected: number[] = []) {
        const plugins = mountPlugins(false)
        const wrapper = mount(ShoppingListEntryInput, {props, global: {plugins}})
        ;(wrapper.vm.$pinia as any)._s.get('user_preference_store').deviceSettings.shopping_selected_shopping_lists = selected
        await wrapper.find('input').setValue('3 cups flour')
        await wrapper.find('input').trigger('keyup.enter')
        await flushPromises()
        return wrapper
    }

    it('has the amount, unit and food the parser read, and no meal plan', async () => {
        await submit()

        expect(createObjectMock.mock.calls).toEqual([[{amount: 3, unit: CUP, food: FLOUR, shoppingLists: []}, true]])
    })

    it('counts one of a food the parser read no amount for', async () => {
        apiIngredientParserPostCreateMock.mockResolvedValue({ingredient: {amount: 0, unit: null, food: FLOUR}})
        await submit()

        expect(createObjectMock.mock.calls[0][0].amount).toBe(1)
    })

    it('belongs to the meal plan the input was given', async () => {
        await submit({mealPlanId: 42})

        expect(createObjectMock.mock.calls[0][0].mealplanId).toBe(42)
    })

    it('goes on every selected shopping list and no other', async () => {
        shoppingLists.push({id: 1, name: 'Weekly'}, {id: 2, name: 'Party'}, {id: 3, name: 'Camping'})
        await submit({}, [3, 1])

        expect(createObjectMock.mock.calls[0][0].shoppingLists).toEqual([{id: 1, name: 'Weekly'}, {id: 3, name: 'Camping'}])
    })

    it('keeps the spinner of the search field until the entry is saved, also when saving fails', async () => {
        let finish: (value: undefined) => void = () => {}
        // the store reports a failed save itself and resolves to nothing
        createObjectMock.mockImplementation(() => new Promise(resolve => { finish = resolve }))
        const wrapper = mountInput(true)
        const input = wrapper.find('input')
        await input.setValue('3 cups flour')
        await input.trigger('keydown', {key: 'Enter'})
        await flushPromises()
        const loading = () => wrapper.findComponent({name: 'VAutocomplete'}).props('loading')
        expect(loading()).toBe(true)

        finish(undefined)
        await flushPromises()
        expect(loading()).toBe(false)
    })

    it('stops the spinner of the search field when parsing fails', async () => {
        apiIngredientParserPostCreateMock.mockRejectedValue(new Error('parser down'))
        const wrapper = mountInput(true)
        const input = wrapper.find('input')
        await input.setValue('3 cups flour')
        await input.trigger('keydown', {key: 'Enter'})
        await flushPromises()

        expect(apiIngredientParserPostCreateMock).toHaveBeenCalledTimes(1)
        expect(wrapper.findComponent({name: 'VAutocomplete'}).props('loading')).toBe(false)
    })

    it('reports a failed parse, adds nothing and keeps the text', async () => {
        const failure = new Error('parser down')
        apiIngredientParserPostCreateMock.mockRejectedValue(failure)
        const wrapper = await submit()

        expect(addError.mock.calls).toEqual([['CREATE_ERROR', failure]])
        expect(createObjectMock).not.toHaveBeenCalled()
        expect(wrapper.find('input').element.value).toBe('3 cups flour')
    })
})
