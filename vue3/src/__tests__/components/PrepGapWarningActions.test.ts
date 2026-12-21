/**
 * The "Missing: ..." line of the meal plan warning can be fixed where it is read: a cart adds those foods to the
 * shopping list, a jar says they are on hand. One pair of buttons acts on the whole line.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createPinia, setActivePinia} from 'pinia'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import PrepGapWarning from '@/components/display/PrepGapWarning.vue'
import {useMealPlanStore} from '@/stores/MealPlanStore'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

describe('PrepGapWarning actions on the Missing line', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    let refresh: ReturnType<typeof vi.fn>
    let pinia: ReturnType<typeof createPinia>

    beforeEach(() => {
        resetApiMock()
        pinia = createPinia()
        setActivePinia(pinia)
        refresh = vi.fn().mockResolvedValue(undefined)
        useMealPlanStore().refreshPrepGaps = refresh as any
        apiMock.apiShoppingListEntryList = vi.fn().mockResolvedValue({count: 0, results: []})
        apiMock.apiShoppingListEntryCreate = vi.fn().mockResolvedValue({})
        apiMock.apiInventoryEntryStockUpCreate = vi.fn().mockResolvedValue({created: 2})
    })
    afterEach(() => wrapper?.unmount())

    function mountWarning(props: Record<string, unknown>) {
        const i18n = createI18n({
            legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false,
            messages: {en: {PrepNotPlanned: 'Not planned: {names}', MissingFoods: 'Missing: {names}', Add_to_Shopping: 'Add to Shopping', MarkOnHand: 'I have these', OnShoppingList: 'On the shopping list'}},
        })
        wrapper = mount(PrepGapWarning, {
            props,
            global: {plugins: [i18n, pinia], stubs: {VMenu: {template: '<div class="menu-stub"><slot /></div>'}}},
        })
        return wrapper
    }

    const missing = {missing: ['Anchovy', 'Zucchini'], missingIds: [11, 12]}

    it('offers a cart and a jar on the Missing line', () => {
        const w = mountWarning(missing)

        expect(w.find('[data-test="missing-shop"]').exists()).toBe(true)
        expect(w.find('[data-test="missing-have"]').exists()).toBe(true)
    })

    it('offers nothing to press when the foods are only named (no ids)', () => {
        const w = mountWarning({missing: ['Anchovy']})

        expect(w.find('[data-test="missing-shop"]').exists()).toBe(false)
        expect(w.find('[data-test="missing-have"]').exists()).toBe(false)
    })

    it('has no cart or jar on a line about an unplanned sub-recipe', () => {
        const w = mountWarning({names: ['Simple syrup']})

        expect(w.find('[data-test="missing-shop"]').exists()).toBe(false)
    })

    it('adds every food on the line to the shopping list with the cart', async () => {
        const w = mountWarning(missing)

        await w.find('[data-test="missing-shop"]').trigger('click')
        await flushPromises()

        const added = (apiMock.apiShoppingListEntryCreate as any).mock.calls.map((c: any[]) => c[0].shoppingListEntry.food.id)
        expect(added).toEqual([11, 12])
    })

    it('leaves a food that is already on the list alone', async () => {
        apiMock.apiShoppingListEntryList = vi.fn().mockImplementation(async ({food}: {food: number}) => ({count: food === 11 ? 1 : 0, results: []}))
        const w = mountWarning(missing)

        await w.find('[data-test="missing-shop"]').trigger('click')
        await flushPromises()

        const added = (apiMock.apiShoppingListEntryCreate as any).mock.calls.map((c: any[]) => c[0].shoppingListEntry.food.id)
        expect(added).toEqual([12])
    })

    it('shows the line is on the list afterwards, in place of the cart', async () => {
        const w = mountWarning(missing)

        await w.find('[data-test="missing-shop"]').trigger('click')
        await flushPromises()

        expect(w.find('[data-test="missing-shop"]').exists()).toBe(false)
        expect(w.find('[data-test="missing-on-list"]').exists()).toBe(true)
    })

    it('says the foods are on hand with the jar: one pantry entry each, then asks what is missing again', async () => {
        const w = mountWarning(missing)

        await w.find('[data-test="missing-have"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiInventoryEntryStockUpCreate).toHaveBeenCalledWith({stockUp: {items: [{food: 11, amount: 1}, {food: 12, amount: 1}]}})
        expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('does not reach the row around it when a button is pressed', async () => {
        const onRowClick = vi.fn()
        const w = mountWarning(missing)
        w.element.parentElement?.addEventListener('click', onRowClick)

        await w.find('[data-test="missing-shop"]').trigger('click')
        await flushPromises()

        expect(onRowClick).not.toHaveBeenCalled()
    })
})
