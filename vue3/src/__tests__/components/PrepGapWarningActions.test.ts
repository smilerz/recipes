/**
 * The "Missing: ..." line of the meal plan warning is fixed through the dialogs the app already has: the cart opens the
 * dish's shopping dialog, the jar opens the pantry quick-add dialog for each food on the line, one after the other.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createPinia, setActivePinia} from 'pinia'
import {defineComponent} from 'vue'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeFood, makeMealPlan, makeRecipeOverview} from '@/__tests__/factories'
import PrepGapWarning from '@/components/display/PrepGapWarning.vue'
import {useMealPlanStore} from '@/stores/MealPlanStore'
import {ErrorMessageType} from '@/stores/MessageStore'

const quickAdd = vi.fn()
const addError = vi.fn()
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError, addPreparedMessage: vi.fn(), addMessage: vi.fn()})}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@/composables/useInventoryActions', async (imp) => ({...(await imp<any>()), useInventoryActions: () => ({quickAddToInventory: quickAdd})}))

const ShoppingStub = defineComponent({
    name: 'AddToShoppingDialog',
    props: ['modelValue', 'recipe', 'mealPlan'],
    emits: ['update:modelValue', 'created'],
    template: '<div class="shop-stub" :data-open="modelValue"></div>',
})
const InventoryStub = defineComponent({name: 'InventoryQuickAddDialog', template: '<div class="inventory-stub"></div>'})

describe('PrepGapWarning actions on the Missing line', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    let refresh: ReturnType<typeof vi.fn>
    let pinia: ReturnType<typeof createPinia>
    const dish = makeMealPlan({id: 10, servings: 2, recipe: makeRecipeOverview({id: 1, name: 'Mojito night', servings: 4})} as any)

    beforeEach(() => {
        resetApiMock()
        quickAdd.mockReset().mockResolvedValue(true)
        addError.mockReset()
        pinia = createPinia()
        setActivePinia(pinia)
        refresh = vi.fn().mockResolvedValue(undefined)
        useMealPlanStore().refreshPrepGaps = refresh as any
    })
    afterEach(() => wrapper?.unmount())

    function mountWarning(props: Record<string, unknown>, {realMenu = false, attach = false} = {}) {
        const i18n = createI18n({
            legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false,
            messages: {en: {PrepNotPlanned: 'Not planned: {names}', MissingFoods: 'Missing: {names}', Add_to_Shopping: 'Add to Shopping', Add_to_Plan: 'Add to Plan', Add_to_Pantry: 'Add to Pantry', OnShoppingList: 'On the shopping list'}},
        })
        wrapper = mount(PrepGapWarning, {
            props,
            ...(realMenu || attach ? {attachTo: document.body} : {}),
            global: {plugins: [i18n, pinia], stubs: {...(realMenu ? {} : {VMenu: {template: '<div class="menu-stub"><slot /></div>'}}), AddToShoppingDialog: ShoppingStub, InventoryQuickAddDialog: InventoryStub}},
        })
        return wrapper
    }

    const missing = {missing: ['Anchovy', 'Zucchini'], missingIds: [11, 12], plan: dish}

    it('offers a cart and a jar on the Missing line', () => {
        const w = mountWarning(missing)

        expect(w.find('[data-test="missing-shop"]').exists()).toBe(true)
        expect(w.find('[data-test="missing-have"]').exists()).toBe(true)
    })

    it('offers nothing to press when the foods are only named (no ids)', () => {
        const w = mountWarning({missing: ['Anchovy'], plan: dish})

        expect(w.find('[data-test="missing-shop"]').exists()).toBe(false)
        expect(w.find('[data-test="missing-have"]').exists()).toBe(false)
    })

    it('has no cart or jar on a line about an unplanned sub-recipe', () => {
        const w = mountWarning({names: ['Simple syrup']})

        expect(w.find('[data-test="missing-shop"]').exists()).toBe(false)
    })

    it('opens the dish\'s shopping dialog with the cart, and writes nothing itself', async () => {
        const w = mountWarning(missing)
        const dialog = w.findComponent(ShoppingStub)
        expect(dialog.props('modelValue')).toBe(false)

        await w.find('[data-test="missing-shop"]').trigger('click')

        expect(dialog.props('modelValue')).toBe(true)
        expect(dialog.props('recipe')).toMatchObject({id: 1})
        expect(dialog.props('mealPlan')).toMatchObject({id: 10})
        expect(apiMock.apiShoppingListEntryCreate).not.toHaveBeenCalled()
    })

    it('shows the line is on the list once the dialog has added the foods, in place of the cart', async () => {
        const w = mountWarning(missing)
        await w.find('[data-test="missing-shop"]').trigger('click')

        w.findComponent(ShoppingStub).vm.$emit('created')
        await flushPromises()

        expect(w.find('[data-test="missing-shop"]').exists()).toBe(false)
        expect(w.find('[data-test="missing-on-list"]').exists()).toBe(true)
    })

    it('opens the pantry dialog for each food on the line, one after the other', async () => {
        const w = mountWarning(missing)

        await w.find('[data-test="missing-have"]').trigger('click')
        await flushPromises()

        expect(quickAdd.mock.calls.map(c => c[0])).toEqual([{id: 11, name: 'Anchovy'}, {id: 12, name: 'Zucchini'}])
        expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('stops at a food whose dialog was cancelled, and asks again only for what was added', async () => {
        quickAdd.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
        const w = mountWarning({missing: ['Anchovy', 'Zucchini', 'Lime'], missingIds: [11, 12, 13], plan: dish})

        await w.find('[data-test="missing-have"]').trigger('click')
        await flushPromises()

        expect(quickAdd).toHaveBeenCalledTimes(2)
        expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('does not ask again when the first dialog was cancelled', async () => {
        quickAdd.mockResolvedValue(false)
        const w = mountWarning(missing)

        await w.find('[data-test="missing-have"]').trigger('click')
        await flushPromises()

        expect(quickAdd).toHaveBeenCalledTimes(1)
        expect(refresh).not.toHaveBeenCalled()
    })

    it('does not reach the row around it when a button is pressed', async () => {
        const onRowClick = vi.fn()
        const w = mountWarning(missing)
        w.element.parentElement?.addEventListener('click', onRowClick)
        w.element.addEventListener('click', onRowClick)  // the row: the template's comment makes w.element what holds the button

        await w.find('[data-test="missing-shop"]').trigger('click')

        expect(onRowClick).not.toHaveBeenCalled()
    })

    // ---- the "isn't planned" line: a sub-recipe whose food is already in the pantry needs no prep, so it can be stocked from here
    describe('the jar on the line about unplanned sub-recipes', () => {
        const syrup = {id: 21, name: 'Simple syrup'}
        const ice = {id: 22, name: 'Cranberry ice'}
        const unplanned = {names: ['Simple syrup', 'Cranberry ice'], subs: [syrup, ice], plan: dish}
        const foodFor = (id: number, name: string) => ({results: [makeFood({id: id + 100, name})]})

        it('offers a jar beside the plus when there are sub-recipes to act on', () => {
            const w = mountWarning(unplanned)

            expect(w.find('[data-test="prep-have"]').exists()).toBe(true)
            expect(w.find('[data-test="prep-plan"]').exists()).toBe(true)
        })

        it('offers no jar when the line is only names', () => {
            const w = mountWarning({names: ['Simple syrup']})

            expect(w.find('[data-test="prep-have"]').exists()).toBe(false)
        })

        it('finds the food of each sub-recipe and opens the pantry dialog for them one after the other', async () => {
            apiMock.apiFoodList.mockImplementation(async ({recipe}: any) => recipe === 21 ? foodFor(21, 'Simple syrup') : foodFor(22, 'Cranberry ice'))
            const w = mountWarning(unplanned)

            await w.find('[data-test="prep-have"]').trigger('click')
            await flushPromises()

            expect(apiMock.apiFoodList.mock.calls.map(c => c[0].recipe)).toEqual([21, 22])
            expect(quickAdd.mock.calls.map(c => c[0])).toEqual([{id: 121, name: 'Simple syrup'}, {id: 122, name: 'Cranberry ice'}])
            expect(refresh).toHaveBeenCalledTimes(1)
        })

        it('stops at a dialog that was cancelled and asks again only for what was stocked', async () => {
            apiMock.apiFoodList.mockImplementation(async ({recipe}: any) => foodFor(recipe, `Food ${recipe}`))
            quickAdd.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
            const w = mountWarning({...unplanned, subs: [syrup, ice, {id: 23, name: 'Lime cordial'}]})

            await w.find('[data-test="prep-have"]').trigger('click')
            await flushPromises()

            expect(quickAdd).toHaveBeenCalledTimes(2)
            expect(refresh).toHaveBeenCalledTimes(1)
        })

        it('says so, and opens nothing for it, when a sub-recipe has no food to stock', async () => {
            apiMock.apiFoodList.mockImplementation(async ({recipe}: any) => recipe === 21 ? {results: []} : foodFor(22, 'Cranberry ice'))
            const w = mountWarning(unplanned)

            await w.find('[data-test="prep-have"]').trigger('click')
            await flushPromises()

            expect(quickAdd.mock.calls.map(c => c[0])).toEqual([{id: 122, name: 'Cranberry ice'}])
            expect(addError).toHaveBeenCalledTimes(1)
        })

        it('offers all three actions for a food that can be made: the cart, the jar and the meal plan', () => {
            const w = mountWarning(unplanned)

            expect(w.findComponent('[data-test="prep-shop"]').props('icon')).toBe('$shopping')
            expect(w.find('[data-test="prep-have"]').exists()).toBe(true)
            expect(w.find('[data-test="prep-plan"]').exists()).toBe(true)
        })

        it('opens the dish\'s shopping dialog with the cart, so the food can be bought instead of made', async () => {
            const w = mountWarning(unplanned)
            const dialog = w.findComponent(ShoppingStub)
            expect(dialog.props('modelValue')).toBe(false)

            await w.find('[data-test="prep-shop"]').trigger('click')

            expect(dialog.props('modelValue')).toBe(true)
            expect(dialog.props('mealPlan')).toMatchObject({id: 10})
        })

        it('words its three actions alike: Add to Shopping, Add to Pantry, Add to Plan', () => {
            const w = mountWarning(unplanned)

            expect(w.find('[data-test="prep-shop"]').attributes('aria-label')).toBe('Add to Shopping')
            expect(w.find('[data-test="prep-have"]').attributes('aria-label')).toBe('Add to Pantry')
            expect(w.find('[data-test="prep-plan"]').attributes('aria-label')).toBe('Add to Plan')
            for (const name of ['shop', 'have', 'plan']) {
                const button = w.get(`[data-test="prep-${name}"]`)
                expect(button.attributes('title')).toBe(button.attributes('aria-label'))
            }
            expect(w.get('[data-test="prep-gap-line"]').findAll('button').map(b => b.attributes('data-test'))).toEqual(['prep-shop', 'prep-have', 'prep-plan'])
        })

        it('words the jar on the Missing line the same way', () => {
            const w = mountWarning({missing: ['Anchovy'], missingIds: [11], plan: dish})

            expect(w.find('[data-test="missing-have"]').attributes('aria-label')).toBe('Add to Pantry')
            expect(w.find('[data-test="missing-have"]').attributes('title')).toBe('Add to Pantry')
            expect(w.find('[data-test="missing-shop"]').attributes('aria-label')).toBe('Add to Shopping')
        })

        it('plans with the meal plan icon, so the plus is not mistaken for adding something else', () => {
            const w = mountWarning(unplanned)

            expect(w.findComponent('[data-test="prep-plan"]').props('icon')).toBe('$mealplan')
            expect(w.findComponent('[data-test="prep-have"]').props('icon')).toBe('$pantry')
        })

        it('does not reach the row around it when pressed', async () => {
            apiMock.apiFoodList.mockResolvedValue(foodFor(21, 'Simple syrup'))
            const onRowClick = vi.fn()
            const w = mountWarning(unplanned)
            w.element.parentElement?.addEventListener('click', onRowClick)
            w.element.addEventListener('click', onRowClick)  // the row: the template's comment makes w.element what holds the button

            await w.find('[data-test="prep-have"]').trigger('click')

            expect(onRowClick).not.toHaveBeenCalled()
        })
    })

    it('lays a see-through scrim under the open warning, which takes the outside click', async () => {
        const w = mountWarning({names: ['Simple syrup']}, {realMenu: true})

        await flushPromises()  // the menu finds the button it belongs to after the mount
        await w.get('button').trigger('click')
        await new Promise(resolve => setTimeout(resolve, 0))
        await flushPromises()

        const scrim = document.body.querySelector('.v-overlay--active .v-overlay__scrim') as HTMLElement
        expect(scrim).not.toBeNull()
        expect(scrim.classList.contains('bg-transparent')).toBe(true)
    })

    it.each([['click', 'click'], ['Enter', 'keydown.enter']])('keeps %s on the warning itself away from the row around it', async (_name, event) => {
        const w = mountWarning({names: ['Simple syrup']}, {attach: true})
        const reached = vi.fn()
        const button = w.get('button')
        button.element.parentElement!.addEventListener(event.split('.')[0]!, reached)

        await button.trigger(event)

        expect(reached).not.toHaveBeenCalled()
    })

    it.each([
        ['missing-have', {missing: ['Anchovy'], missingIds: [11], plan: dish}],
        ['prep-have', {names: ['Simple syrup'], subs: [{id: 21, name: 'Simple syrup'}], plan: dish}],
    ])('holds %s while the pantry dialog is open, and reports a failure', async (button, props) => {
        apiMock.apiFoodList.mockResolvedValue({results: [makeFood({id: 121, name: 'Simple syrup'})]})
        let fail: (err: Error) => void = () => {}
        quickAdd.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject }))
        const w = mountWarning(props)
        const pressed = () => w.get(`[data-test="${button}"]`)

        await pressed().trigger('click')
        await flushPromises()
        expect(pressed().attributes('disabled')).toBeDefined()
        expect(pressed().classes()).toContain('v-btn--loading')

        const failure = new Error('offline')
        fail(failure)
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.CREATE_ERROR, failure)
        expect(pressed().attributes('disabled')).toBeUndefined()
        expect(pressed().classes()).not.toContain('v-btn--loading')
        expect(refresh).not.toHaveBeenCalled()
    })

    it('closes with a click outside without that click reaching what is under it (an invisible scrim)', () => {
        const w = mountWarning({names: ['Simple syrup'], subs: [{id: 21, name: 'Simple syrup'}], plan: dish})

        expect(w.find('.menu-stub').attributes('scrim')).toBe('transparent')
    })
})
