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
import {makeMealPlan, makeRecipeOverview} from '@/__tests__/factories'
import PrepGapWarning from '@/components/display/PrepGapWarning.vue'
import {useMealPlanStore} from '@/stores/MealPlanStore'

const quickAdd = vi.fn()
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
        pinia = createPinia()
        setActivePinia(pinia)
        refresh = vi.fn().mockResolvedValue(undefined)
        useMealPlanStore().refreshPrepGaps = refresh as any
    })
    afterEach(() => wrapper?.unmount())

    function mountWarning(props: Record<string, unknown>) {
        const i18n = createI18n({
            legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false,
            messages: {en: {PrepNotPlanned: 'Not planned: {names}', MissingFoods: 'Missing: {names}', Add_to_Shopping: 'Add to Shopping', MarkOnHand: 'I have these', OnShoppingList: 'On the shopping list'}},
        })
        wrapper = mount(PrepGapWarning, {
            props,
            global: {plugins: [i18n, pinia], stubs: {VMenu: {template: '<div class="menu-stub"><slot /></div>'}, AddToShoppingDialog: ShoppingStub, InventoryQuickAddDialog: InventoryStub}},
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

        await w.find('[data-test="missing-shop"]').trigger('click')

        expect(onRowClick).not.toHaveBeenCalled()
    })
})
