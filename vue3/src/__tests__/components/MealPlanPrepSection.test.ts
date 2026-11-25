import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {DateTime} from 'luxon'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeIngredient, makeMealPlan, makeMealType, makeRecipe, makeRecipeOverview, makeStep} from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError: vi.fn(), addPreparedMessage: vi.fn(), addMessage: vi.fn(), messages: [], snackbarQueue: []}),
}))

import MealPlanPrepSection from '@/components/display/MealPlanPrepSection.vue'

const DISH_DATE = new Date(2026, 10, 26, 12, 0)  // Thu 11/26, the day of the Daiquiri
const mealType = makeMealType({id: 3, name: 'Drinks'})

describe('MealPlanPrepSection', () => {
    let wrappers: ReturnType<typeof mount>[] = []

    beforeEach(() => {
        resetApiMock()
        apiMock.apiRecipeRetrieve = vi.fn()
        apiMock.apiRecipeRelatedList = vi.fn()
        apiMock.apiMealPlanList = vi.fn().mockResolvedValue({results: []})
        apiMock.apiMealPlanCreate = vi.fn().mockImplementation(({mealPlan}: any) => Promise.resolve({...mealPlan, id: 900}))
        apiMock.apiMealPlanPartialUpdate = vi.fn().mockImplementation(({id, patchedMealPlan}: any) => Promise.resolve({id, ...patchedMealPlan}))
        wrappers = []
    })

    afterEach(() => wrappers.forEach(w => w.unmount()))

    /** a Daiquiri (recipe servings 1, planned for 2) whose food "Simple syrup" is a recipe of 4 servings */
    async function mountPrep({related = [makeRecipe({id: 2, name: 'Simple syrup', servings: 4})], dishSteps = [] as any[], props = {}} = {}) {
        apiMock.apiRecipeRetrieve.mockImplementation(({id}: any) =>
            Promise.resolve(id === 1 ? makeRecipe({id: 1, name: 'Daiquiri', servings: 1, steps: dishSteps}) : related.find(r => r.id === id)))
        apiMock.apiRecipeRelatedList.mockResolvedValue(related.map(r => ({id: r.id, name: r.name})))
        const pinia = createPinia()
        setActivePinia(pinia)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const wrapper = mount(MealPlanPrepSection, {
            attachTo: document.body,
            props: {recipe: makeRecipeOverview({id: 1, name: 'Daiquiri'}), servings: 2, fromDate: DISH_DATE, mealType, dishName: 'Daiquiri', addShopping: true, ...props},
            global: {plugins: [pinia, i18n]},
        })
        wrappers.push(wrapper)
        await flushPromises()
        return wrapper
    }

    it('shows nothing for a recipe without sub-recipes', async () => {
        const wrapper = await mountPrep({related: []})

        expect((wrapper.vm as any).rows).toHaveLength(0)
        expect(document.body.textContent).not.toContain('Simple syrup')
    })

    it('lists each sub-recipe', async () => {
        await mountPrep()

        expect(document.body.textContent).toContain('Simple syrup')
    })

    it('looks for the sub-recipe on the plan from today up to the dish\'s date', async () => {
        await mountPrep()

        expect(apiMock.apiMealPlanList).toHaveBeenCalledWith({recipe: ['2'], fromDate: DateTime.now().toISODate(), toDate: '2026-11-26', pageSize: 50})
    })

    it('creates nothing when Make is left at No', async () => {
        const wrapper = await mountPrep()

        await (wrapper.vm as any).commit()

        expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()
        expect(apiMock.apiMealPlanPartialUpdate).not.toHaveBeenCalled()
    })

    it('makes Yes create a prep entry on the dish\'s day, scaled to the dish, with its note', async () => {
        const wrapper = await mountPrep()

        ;(wrapper.vm as any).setMake(2, true)
        await (wrapper.vm as any).commit()

        expect(apiMock.apiMealPlanCreate).toHaveBeenCalledTimes(1)
        const sent = apiMock.apiMealPlanCreate.mock.calls[0][0].mealPlan
        expect(sent.recipe.id).toBe(2)
        expect(sent.servings).toBe(8)  // 4 servings of syrup x the dish's factor of 2
        expect(sent.fromDate).toEqual(DISH_DATE)
        expect(sent.toDate).toEqual(DISH_DATE)
        expect(sent.mealType).toEqual(mealType)
        expect(sent.note).toBe('for Daiquiri 11/26')
        expect(sent.addshopping).toBe(true)
    })

    it('puts shopping lines on a prep entry only when the dish\'s own shopping is on', async () => {
        const wrapper = await mountPrep({props: {addShopping: false}})

        ;(wrapper.vm as any).setMake(2, true)
        await (wrapper.vm as any).commit()

        expect(apiMock.apiMealPlanCreate.mock.calls[0][0].mealPlan.addshopping).toBe(false)
    })

    it('scales a step-embedded recipe by the fraction the step uses', async () => {
        const wrapper = await mountPrep({dishSteps: [makeStep({id: 5, stepRecipe: 2, stepRecipeScale: 0.5, ingredients: []})]})

        ;(wrapper.vm as any).setMake(2, true)
        await (wrapper.vm as any).commit()

        expect(apiMock.apiMealPlanCreate.mock.calls[0][0].mealPlan.servings).toBe(4)  // 4 x 2 x 0.5
    })

    it('reports a sub-recipe as made once Yes is chosen, and not when it is left at No', async () => {
        const wrapper = await mountPrep()
        expect((wrapper.vm as any).madeRecipeIds).toEqual([])

        ;(wrapper.vm as any).setMake(2, true)
        expect((wrapper.vm as any).madeRecipeIds).toEqual([2])

        ;(wrapper.vm as any).setMake(2, false)
        expect((wrapper.vm as any).madeRecipeIds).toEqual([])
    })

    describe('a sub-recipe that is already planned', () => {
        const planned = makeMealPlan({id: 77, recipe: makeRecipeOverview({id: 2, name: 'Simple syrup'}), servings: 8, note: 'for Pink Flag 11/27',
            fromDate: new Date(2026, 10, 25, 12, 0)})

        beforeEach(() => {
            apiMock.apiMealPlanList.mockResolvedValue({results: [planned]})
        })

        it('lists the planned entry in place of the Make question', async () => {
            const wrapper = await mountPrep()

            const row = (wrapper.vm as any).rows[0]
            expect(row.planned.map((p: any) => p.id)).toEqual([77])
            expect(document.body.textContent).toContain('for Pink Flag 11/27')
        })

        it('reports it as made, since it is already planned', async () => {
            const wrapper = await mountPrep()

            expect((wrapper.vm as any).madeRecipeIds).toEqual([2])
        })

        it('does nothing when the existing batch is left as it is', async () => {
            const wrapper = await mountPrep()

            await (wrapper.vm as any).commit()

            expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()
            expect(apiMock.apiMealPlanPartialUpdate).not.toHaveBeenCalled()
        })

        it('adds servings to the entry and the dish to its note when saved', async () => {
            const wrapper = await mountPrep()

            ;(wrapper.vm as any).addServings(77, 3)
            await (wrapper.vm as any).commit()

            expect(apiMock.apiMealPlanPartialUpdate).toHaveBeenCalledWith({
                id: 77,
                patchedMealPlan: {servings: 11, note: 'for Pink Flag 11/27; Daiquiri 11/26'},
            })
        })

        it('starts the amount to add at the sub-recipe scaled to the dish', async () => {
            const wrapper = await mountPrep()

            expect((wrapper.vm as any).rows[0].defaultServings).toBe(8)
        })

        it('adds another entry on a day of its choosing', async () => {
            const wrapper = await mountPrep()

            ;(wrapper.vm as any).addEntry(2)
            await (wrapper.vm as any).commit()

            expect(apiMock.apiMealPlanCreate).toHaveBeenCalledTimes(1)
            expect(apiMock.apiMealPlanCreate.mock.calls[0][0].mealPlan.servings).toBe(8)
        })
    })
})
