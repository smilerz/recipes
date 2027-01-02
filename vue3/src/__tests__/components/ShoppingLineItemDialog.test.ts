/**
 * Moving a food to other shopping lists from the item dialog replaced the lists of its entries with one request
 * each, behind the store's back: nothing was added to the undo history, so Undo could not take it back. It now goes
 * through the store, like the batch actions.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {reactive, ref} from 'vue'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeShoppingListEntry, makeUserPreference} from '@/__tests__/factories'

vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_k: string, d: any) => ref(d)}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
vi.mock('vue-router', () => ({useRouter: () => ({push: vi.fn().mockResolvedValue(undefined)})}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vue-i18n')>()),
    useI18n: () => ({t: (key: string) => key}),
}))

import ShoppingLineItemDialog from '@/components/dialogs/ShoppingLineItemDialog.vue'
import ModelSelect from '@/components/inputs/ModelSelect.vue'
import ScalableNumberInput from '@/components/inputs/ScalableNumberInput.vue'
import {useShoppingStore} from '@/stores/ShoppingStore'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'

function mountDialog(entries: any[]) {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference() as any
            store.userSettings.shoppingUpdateFoodLists = false
            store.activeSpace = {id: 1} as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(ShoppingLineItemDialog, {
        attachTo: document.body,
        props: {
            modelValue: true,
            shoppingListFood: {food: {id: 1, name: 'saffron bitters'}, entries: new Map(entries.map(e => [e.id, e]))} as any,
        },
        global: {
            plugins: [pinia, i18n],
            stubs: {
                ModelSelect: {props: ['model'], template: '<div class="stub-model-select"/>'},
                ModelEditDialog: {template: '<div/>'},
                ShoppingListsBar: {template: '<div/>'},
            },
        },
    })
}

describe('ShoppingLineItemDialog', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('setting a category from the dialog is in the undo history', async () => {
        const w = mountDialog([makeShoppingListEntry({id: 7})])
        const spy = vi.spyOn(useShoppingStore(), 'updateCategories').mockImplementation(() => {})

        const category = w.findAllComponents(ModelSelect).find(c => c.props('model') === 'SupermarketCategory')!
        category.vm.$emit('update:modelValue', {id: 3, name: 'Canned beans'})
        await flushPromises()

        expect(spy).toHaveBeenCalledWith([expect.objectContaining({food: expect.objectContaining({id: 1})})], {id: 3, name: 'Canned beans'}, true)
        w.unmount()
    })

    it('moving the food to other lists goes through the store, with undo, for every entry of the food', async () => {
        const a = makeShoppingListEntry({id: 7, shoppingLists: []})
        const b = makeShoppingListEntry({id: 8, shoppingLists: []})
        const w = mountDialog([a, b])
        const spy = vi.spyOn(useShoppingStore(), 'updateEntryShoppingLists').mockResolvedValue(undefined as any)

        const lists = w.findAllComponents(ModelSelect).find(c => c.props('model') === 'ShoppingList')!
        lists.vm.$emit('update:modelValue', [{id: 6, name: 'Party'}])
        await flushPromises()

        expect(spy).toHaveBeenCalledWith([a, b], [{id: 6, name: 'Party'}], true)
        w.unmount()
    })
    // an entry's amount is the shared number field (÷, −, +, ×), not a row of four buttons of its own; each change is saved
    describe('the amount of an entry', () => {
        it('is scaled with the shared number field, and each change is saved', async () => {
            apiMock.apiShoppingListEntryPartialUpdate = vi.fn().mockResolvedValue({})
            const w = mountDialog([makeShoppingListEntry({id: 1, amount: 4, ingredient: undefined})])
            await flushPromises()

            const field = w.findComponent(ScalableNumberInput)
            expect(field.exists()).toBe(true)
            await field.find('[data-test="scale-double"]').trigger('click')

            expect(apiMock.apiShoppingListEntryPartialUpdate).toHaveBeenCalledWith({id: 1, patchedShoppingListEntry: {amount: 8}})
            w.unmount()
        })

        it('has one ÷ and one ×, not a second set in a row of buttons', async () => {
            const w = mountDialog([makeShoppingListEntry({id: 1, amount: 4, ingredient: undefined})])
            await flushPromises()

            expect(document.body.querySelectorAll('.fa-divide')).toHaveLength(1)
            expect(document.body.querySelectorAll('.fa-times')).toHaveLength(1)
            // they are the number field's own, and the ÷ halves the entry
            expect(w.findComponent(ScalableNumberInput).element.querySelectorAll('.fa-divide, .fa-times')).toHaveLength(2)
            apiMock.apiShoppingListEntryPartialUpdate = vi.fn().mockResolvedValue({})
            await w.findComponent(ScalableNumberInput).find('[data-test="scale-halve"]').trigger('click')
            expect(apiMock.apiShoppingListEntryPartialUpdate).toHaveBeenCalledWith({id: 1, patchedShoppingListEntry: {amount: 2}})
            w.unmount()
        })

        it('is not changed here for an entry that comes from a recipe\'s ingredient', async () => {
            const w = mountDialog([makeShoppingListEntry({id: 2, amount: 4, ingredient: 5 as any})])
            await flushPromises()

            expect(w.findComponent(ScalableNumberInput).exists()).toBe(false)
            w.unmount()
        })
    })

    // regression coverage (written after the dialog moved onto DialogShell, not test-first): what the dialog shows about each entry
    it('shows when an entry was completed, where it came from and until when it is postponed', async () => {
        const future = new Date(Date.now() + 3 * 24 * 3600 * 1000)
        const w = mountDialog([
            makeShoppingListEntry({id: 1, completedAt: new Date(2026, 0, 5)}),
            makeShoppingListEntry({id: 2, listRecipe: 9, listRecipeData: {recipe: 4, servings: 2, recipeData: {name: 'Pasta al forno'}}} as any),
            makeShoppingListEntry({id: 3, delayUntil: future}),
        ])
        await flushPromises()

        const text = document.body.textContent ?? ''
        expect(document.body.querySelectorAll('.fa-check').length).toBeGreaterThan(0)
        expect(text).toContain('2 x Pasta al forno')
        expect(text).toContain('PostponedUntil')
        // each on its own entry, in the order of the entries
        const items = [...document.body.querySelectorAll('.v-list-item')].map(i => ({
            done: i.textContent!.includes('Completed'),
            check: i.querySelector('.fa-check') !== null,
            recipe: i.textContent!.includes('2 x Pasta al forno'),
            postponed: i.textContent!.includes('PostponedUntil'),
        }))
        expect(items).toEqual([
            {done: true, check: true, recipe: false, postponed: false},
            {done: false, check: false, recipe: true, postponed: false},
            {done: false, check: false, recipe: false, postponed: true},
        ])
        w.unmount()
    })

    it('deletes an entry from the store and from its own list', async () => {
        const w = mountDialog([makeShoppingListEntry({id: 5}), makeShoppingListEntry({id: 6})])
        const spy = vi.spyOn(useShoppingStore(), 'deleteObject').mockImplementation(() => Promise.resolve() as any)

        const remove = document.body.querySelector('.v-list-item .v-btn[aria-label="Delete"]') as HTMLElement
        remove.click()
        await flushPromises()

        expect(spy).toHaveBeenCalledWith(expect.objectContaining({id: 5}), true)
        expect(spy).toHaveBeenCalledTimes(1)
        expect([...(w.props('shoppingListFood') as any).entries.keys()]).toEqual([6])
        w.unmount()
    })
})

describe('ShoppingLineItemDialog - quick amount clicks', () => {
    beforeEach(() => resetApiMock())

    // each click sent its own PATCH, so the answer to an earlier one could land last
    it('saves one amount at a time and then the latest one', async () => {
        let finishFirst: () => void = () => {}
        apiMock.apiShoppingListEntryPartialUpdate = vi.fn()
            .mockImplementationOnce(() => new Promise<any>(resolve => finishFirst = () => resolve({})))
            .mockResolvedValue({})
        // reactive, as the entries of the store are
        const w = mountDialog([reactive(makeShoppingListEntry({id: 1, amount: 4, ingredient: undefined}))])
        await flushPromises()
        const double = w.findComponent(ScalableNumberInput).find('[data-test="scale-double"]')

        await double.trigger('click')
        await double.trigger('click')
        await double.trigger('click')

        expect(apiMock.apiShoppingListEntryPartialUpdate).toHaveBeenCalledTimes(1)
        finishFirst()
        await flushPromises()

        const sent = apiMock.apiShoppingListEntryPartialUpdate.mock.calls.map((c: any[]) => c[0].patchedShoppingListEntry.amount)
        expect(sent).toEqual([8, 32])
        w.unmount()
    })

    it('shows the saved amount again when a save fails', async () => {
        apiMock.apiShoppingListEntryPartialUpdate = vi.fn().mockRejectedValue(new Error('boom'))
        apiMock.apiShoppingListEntryRetrieve = vi.fn().mockResolvedValue({id: 1, amount: 4})
        const entry = reactive(makeShoppingListEntry({id: 1, amount: 4, ingredient: undefined}))
        const w = mountDialog([entry])
        await flushPromises()
        const addError = vi.spyOn(useMessageStore(), 'addError').mockImplementation(() => {})

        await w.findComponent(ScalableNumberInput).find('[data-test="scale-double"]').trigger('click')
        await flushPromises()

        expect(entry.amount).toBe(4)
        expect(addError).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, expect.objectContaining({message: 'boom'}))
        w.unmount()
    })
})

describe('ShoppingLineItemDialog - entry replaced by a sync during a save', () => {
    beforeEach(() => resetApiMock())

    it('still saves the newest amount', async () => {
        let finishFirst: () => void = () => {}
        apiMock.apiShoppingListEntryPartialUpdate = vi.fn()
            .mockImplementationOnce(() => new Promise<any>(resolve => finishFirst = () => resolve({})))
            .mockResolvedValue({})
        const entry = (amount: number) => reactive(makeShoppingListEntry({id: 1, amount, ingredient: undefined}))
        const w = mountDialog([entry(4)])
        await flushPromises()
        const double = () => w.findComponent(ScalableNumberInput).find('[data-test="scale-double"]').trigger('click')
        await double()

        await w.setProps({shoppingListFood: {food: {id: 1, name: 'saffron bitters'}, entries: new Map([[1, entry(10)]])} as any})
        await double()
        finishFirst()
        await flushPromises()

        const sent = apiMock.apiShoppingListEntryPartialUpdate.mock.calls.map((c: any[]) => c[0].patchedShoppingListEntry.amount)
        expect(sent).toEqual([8, 20])
        w.unmount()
    })
})

describe('ShoppingLineItemDialog - refused save of an entry a sync has replaced', () => {
    beforeEach(() => resetApiMock())

    it('shows the server amount on the entry now on screen', async () => {
        let refuse: () => void = () => {}
        apiMock.apiShoppingListEntryPartialUpdate = vi.fn().mockImplementation(() => new Promise<any>((_, reject) => refuse = () => reject(new Error('boom'))))
        apiMock.apiShoppingListEntryRetrieve = vi.fn().mockResolvedValue({id: 1, amount: 4})
        const entry = (amount: number) => reactive(makeShoppingListEntry({id: 1, amount, ingredient: undefined}))
        const w = mountDialog([entry(4)])
        await flushPromises()
        await w.findComponent(ScalableNumberInput).find('[data-test="scale-double"]').trigger('click')

        const replaced = entry(10)
        await w.setProps({shoppingListFood: {food: {id: 1, name: 'saffron bitters'}, entries: new Map([[1, replaced]])} as any})
        refuse()
        await flushPromises()

        expect(replaced.amount).toBe(4)
        w.unmount()
    })
})

describe('ShoppingLineItemDialog actions on the whole food', () => {
    beforeEach(() => {
        resetApiMock()
        document.body.innerHTML = ''
    })

    const button = (text: string) => [...document.body.querySelectorAll('.v-btn')].find(b => b.textContent!.trim() === text) as HTMLElement
    const two = () => [makeShoppingListEntry({id: 7}), makeShoppingListEntry({id: 8})]

    it.each([
        ['ShopLater', undefined, true],
        ['ShopNow', new Date(Date.now() + 86400000), false],
    ])('%s sets the postponing of every entry, with undo, and closes', async (label, delayUntil, delay) => {
        const entries = two().map(e => ({...e, delayUntil}))
        const w = mountDialog(entries)
        await flushPromises()
        const spy = vi.spyOn(useShoppingStore(), 'delayEntries').mockImplementation(() => {})

        button(label as string).click()
        await flushPromises()

        expect(spy).toHaveBeenCalledWith(entries, delay, true)
        expect(w.emitted('update:modelValue')).toEqual([[false]])
        w.unmount()
    })

    it('Ignore ignores the food of every entry, with undo, and closes', async () => {
        const entries = two()
        const w = mountDialog(entries)
        await flushPromises()
        const spy = vi.spyOn(useShoppingStore(), 'setFoodIgnoredState').mockImplementation(() => {})

        button('Ignore_Shopping').click()
        await flushPromises()

        expect(spy).toHaveBeenCalledWith(entries, true, true)
        expect(w.emitted('update:modelValue')).toEqual([[false]])
        w.unmount()
    })

    it('Delete All deletes each entry, with undo, and closes', async () => {
        const entries = two()
        const w = mountDialog(entries)
        await flushPromises()
        const spy = vi.spyOn(useShoppingStore(), 'deleteObject').mockImplementation(() => Promise.resolve() as any)

        button('Delete_All').click()
        await flushPromises()

        expect(spy.mock.calls).toEqual([[entries[0], true], [entries[1], true]])
        expect(w.emitted('update:modelValue')).toEqual([[false]])
        w.unmount()
    })

    it('the add button adds one of the same food, without a unit, to the entries shown', async () => {
        const w = mountDialog([makeShoppingListEntry({id: 7})])
        await flushPromises()
        const created = makeShoppingListEntry({id: 99})
        const spy = vi.spyOn(useShoppingStore(), 'createObject').mockResolvedValue(created as any)

        ;(document.body.querySelector('.v-btn.bg-success') as HTMLElement).click()
        await flushPromises()

        expect(spy).toHaveBeenCalledWith({food: {id: 1, name: 'saffron bitters'}, unit: null, amount: 1}, false)
        expect([...(w.props('shoppingListFood') as any).entries.keys()]).toEqual([7, 99])
        w.unmount()
    })
})

describe('ShoppingLineItemDialog shopping lists of the food', () => {
    beforeEach(() => {
        resetApiMock()
        document.body.innerHTML = ''
    })

    async function chooseLists() {
        const w = mountDialog([makeShoppingListEntry({id: 7})])
        vi.spyOn(useShoppingStore(), 'updateEntryShoppingLists').mockResolvedValue(undefined as any)
        useUserPreferenceStore().userSettings.shoppingUpdateFoodLists = true
        const lists = w.findAllComponents(ModelSelect).find(c => c.props('model') === 'ShoppingList')!
        lists.vm.$emit('update:modelValue', [{id: 5, name: 'Party'}])
        await flushPromises()
        return w
    }

    it('saves only the lists to the food, so nothing else of it can be overwritten', async () => {
        apiMock.apiFoodPartialUpdate.mockResolvedValue({})

        const w = await chooseLists()

        expect(apiMock.apiFoodPartialUpdate.mock.calls).toEqual([[{id: 1, patchedFood: {shoppingLists: [{id: 5, name: 'Party'}]}}]])
        expect(apiMock.apiFoodUpdate).not.toHaveBeenCalled()
        w.unmount()
    })

    it('reports a food that could not be saved', async () => {
        apiMock.apiFoodPartialUpdate.mockRejectedValue(new Error('boom'))
        const errors = vi.fn()

        const w = mountDialog([makeShoppingListEntry({id: 7})])
        vi.spyOn(useShoppingStore(), 'updateEntryShoppingLists').mockResolvedValue(undefined as any)
        vi.spyOn(useMessageStore(), 'addError').mockImplementation(errors)
        useUserPreferenceStore().userSettings.shoppingUpdateFoodLists = true
        w.findAllComponents(ModelSelect).find(c => c.props('model') === 'ShoppingList')!.vm.$emit('update:modelValue', [])
        await flushPromises()

        expect(errors).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, expect.any(Error))
        w.unmount()
    })
})

describe('ShoppingLineItemDialog - what the item is on now', () => {
    beforeEach(() => resetApiMock())

    it('shows the category of the food and the lists of its entries in the two selects', async () => {
        const party = {id: 6, name: 'Party'}
        const weekly = {id: 9, name: 'Weekly'}
        const entries = [makeShoppingListEntry({id: 7, shoppingLists: [party]}), makeShoppingListEntry({id: 8, shoppingLists: [party, weekly]})]
        const category = {id: 3, name: 'Canned beans'}
        const w = mountDialog(entries)
        await w.setProps({modelValue: false})
        await w.setProps({shoppingListFood: {food: {id: 2, name: 'beans', supermarketCategory: category}, entries: new Map(entries.map(e => [e.id, e]))}, modelValue: true} as any)
        await flushPromises()

        const select = (model: string) => w.findAllComponents(ModelSelect).find(c => c.props('model') === model)!
        // the stub declares no model value, so it arrives as the template wrote it
        expect((select('SupermarketCategory').vm.$attrs as any)['model-value']).toEqual(category)
        expect((select('ShoppingList').vm.$attrs as any)['model-value']).toEqual([party, weekly])
        w.unmount()
    })

    it('names the button that adds an entry', async () => {
        const w = mountDialog([makeShoppingListEntry({id: 7})])
        await flushPromises()

        const add = document.body.querySelector('.fa-plus, .v-btn.bg-success')!.closest('.v-btn')!
        expect(add.getAttribute('aria-label')).toBe('Add')
        w.unmount()
    })
})
