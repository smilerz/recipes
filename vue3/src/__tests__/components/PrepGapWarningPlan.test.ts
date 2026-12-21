/**
 * The "Not planned: ..." line of the meal plan warning can be fixed where it is read: a green plus plans the sub-recipes
 * on the dish's own day and meal type, as the prep section does. One plus acts on the whole line.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createPinia, setActivePinia} from 'pinia'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeMealPlan, makeRecipeOverview} from '@/__tests__/factories'
import PrepGapWarning from '@/components/display/PrepGapWarning.vue'
import {useMealPlanStore} from '@/stores/MealPlanStore'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

describe('PrepGapWarning plus on the Not planned line', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    let refresh: ReturnType<typeof vi.fn>
    let pinia: ReturnType<typeof createPinia>

    // a dish of a recipe that makes 4, planned for 2, on Sunday 12/27 at dinner
    const mealType = {id: 5, name: 'Dinner', order: 1}
    const dish = makeMealPlan({id: 10, servings: 2, recipe: makeRecipeOverview({id: 1, name: 'Mojito night', servings: 4}), fromDate: new Date(2026, 11, 27, 18), toDate: new Date(2026, 11, 27, 18), mealType} as any)
    const syrup = {id: 2, name: 'Simple syrup'}
    const cordial = {id: 3, name: 'Lime cordial'}

    beforeEach(() => {
        resetApiMock()
        pinia = createPinia()
        setActivePinia(pinia)
        refresh = vi.fn().mockResolvedValue(undefined)
        useMealPlanStore().refreshPrepGaps = refresh as any
        // the sub-recipes make 4 and 2 servings; the related list does not say, so the plus asks for each
        apiMock.apiRecipeRetrieve = vi.fn().mockImplementation(async ({id}: {id: number}) => ({id, servings: id === 2 ? 4 : 2}))
        apiMock.apiMealPlanCreate = vi.fn().mockImplementation(async ({mealPlan}: any) => ({...mealPlan, id: 500}))
    })
    afterEach(() => wrapper?.unmount())

    function mountWarning(props: Record<string, unknown>) {
        const i18n = createI18n({
            legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false,
            messages: {en: {PrepNotPlanned: 'Not planned: {names}', MissingFoods: 'Missing: {names}', PlanPrep: 'Plan it'}},
        })
        wrapper = mount(PrepGapWarning, {
            props,
            global: {plugins: [i18n, pinia], stubs: {VMenu: {template: '<div class="menu-stub"><slot /></div>'}}},
        })
        return wrapper
    }

    const unplanned = {names: ['Simple syrup', 'Lime cordial'], subs: [syrup, cordial], plan: dish}

    it('offers a plus on the Not planned line', () => {
        const w = mountWarning(unplanned)

        expect(w.find('[data-test="prep-plan"]').exists()).toBe(true)
    })

    it('offers nothing to press when the sub-recipes are only named', () => {
        const w = mountWarning({names: ['Simple syrup']})

        expect(w.find('[data-test="prep-plan"]').exists()).toBe(false)
    })

    it('has no plus on the Missing line', () => {
        const w = mountWarning({missing: ['Anchovy'], missingIds: [11], subs: [], plan: dish})

        expect(w.find('[data-test="prep-plan"]').exists()).toBe(false)
    })

    it('plans each sub-recipe on the dish\'s day and meal type, with the servings the prep section would use and a note for the dish', async () => {
        const w = mountWarning(unplanned)

        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()

        const made = (apiMock.apiMealPlanCreate as any).mock.calls.map((c: any[]) => c[0].mealPlan)
        expect(made.map((m: any) => m.recipe.id)).toEqual([2, 3])
        // the dish is planned for 2 of a recipe that makes 4: half of each sub-recipe
        expect(made.map((m: any) => m.servings)).toEqual([2, 1])
        expect(made[0]).toMatchObject({fromDate: dish.fromDate, toDate: dish.fromDate, mealType, note: 'for Mojito night 12/27', addshopping: false})
    })

    it('asks what is not planned again afterwards, so the line goes', async () => {
        const w = mountWarning(unplanned)

        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()

        expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('does not reach the row around it when pressed', async () => {
        const onRowClick = vi.fn()
        const w = mountWarning(unplanned)
        w.element.parentElement?.addEventListener('click', onRowClick)

        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()

        expect(onRowClick).not.toHaveBeenCalled()
    })
})
