// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { DateTime } from 'luxon'
import { makeMealPlan, makeRecipeOverview } from '@/__tests__/factories'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key: string) => key }),
}))

vi.mock('vuetify', () => ({
    useTheme: () => ({ change: vi.fn() }),
}))

vi.mock('vue-router', () => ({
    useRouter: () => ({ push: vi.fn().mockResolvedValue(undefined) }),
}))

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({ value: false }),
}))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

import { useMealPlanStore } from '@/stores/MealPlanStore'

describe('MealPlanStore', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    describe('loadRange', () => {
        it('adds the loaded entries to those already there instead of replacing them', async () => {
            const store = useMealPlanStore()
            store.plans.set(1, makeMealPlan({ id: 1 }))
            apiMock.apiMealPlanList.mockResolvedValue({ results: [makeMealPlan({ id: 2 })], next: null })

            await store.loadRange(new Date('2026-11-26'), new Date('2026-11-29'))

            expect([...store.plans.keys()].sort()).toEqual([1, 2])
        })

        it('asks the API for the given dates and follows the pages', async () => {
            const store = useMealPlanStore()
            apiMock.apiMealPlanList
                .mockResolvedValueOnce({ results: [makeMealPlan({ id: 1 })], next: 'page2' })
                .mockResolvedValueOnce({ results: [makeMealPlan({ id: 2 })], next: null })

            await store.loadRange(new Date(2026, 10, 26), new Date(2026, 10, 29))

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
            expect(apiMock.apiMealPlanList.mock.calls[0][0]).toMatchObject({ fromDate: '2026-11-26', toDate: '2026-11-29', page: 1 })
            expect(apiMock.apiMealPlanList.mock.calls[1][0]).toMatchObject({ page: 2 })
            expect([...store.plans.keys()].sort()).toEqual([1, 2])
        })
    })

    describe('initial state', () => {
        it('starts with empty plans', () => {
            const store = useMealPlanStore()
            expect(store.plans.size).toBe(0)
        })

        it('starts not loading', () => {
            const store = useMealPlanStore()
            expect(store.loading).toBe(false)
        })

        it('planList is empty computed', () => {
            const store = useMealPlanStore()
            expect(store.planList).toEqual([])
        })
    })

    describe('refreshFromAPI', () => {
        it('loads meal plans into store', async () => {
            const store = useMealPlanStore()
            const plan = makeMealPlan({ id: 1 })

            apiMock.apiMealPlanList.mockResolvedValue({
                results: [plan],
                count: 1,
                next: null,
            })

            await store.refreshFromAPI(new Date('2026-03-01'), new Date('2026-03-07'))

            expect(store.plans.size).toBe(1)
            expect(store.plans.get(1)).toEqual(plan)
            expect(store.loading).toBe(false)
        })

        it('planList reflects loaded plans', async () => {
            const store = useMealPlanStore()
            const plan = makeMealPlan({ id: 5, title: 'Dinner' })

            apiMock.apiMealPlanList.mockResolvedValue({
                results: [plan],
                count: 1,
                next: null,
            })

            await store.refreshFromAPI(new Date('2026-03-01'), new Date('2026-03-07'))

            expect(store.planList).toHaveLength(1)
            expect(store.planList[0].title).toBe('Dinner')
        })
    })

    describe('createObject', () => {
        it('adds plan to store on success', async () => {
            const store = useMealPlanStore()
            const plan = makeMealPlan({ id: undefined })
            const created = makeMealPlan({ id: 10 })

            apiMock.apiMealPlanCreate.mockResolvedValue(created)

            const result = await store.createObject(plan)

            expect(result).toEqual(created)
            expect(store.plans.get(10)).toEqual(created)
            expect(store.loading).toBe(false)
        })
    })

    describe('updateObject', () => {
        it('updates plan in store on success', async () => {
            const store = useMealPlanStore()
            const plan = makeMealPlan({ id: 3, title: 'Updated' })

            apiMock.apiMealPlanUpdate.mockResolvedValue(plan)

            await store.updateObject(plan)

            expect(store.plans.get(3)).toEqual(plan)
        })
    })

    describe('deleteObject', () => {
        it('removes plan from store on success', async () => {
            const store = useMealPlanStore()
            const plan = makeMealPlan({ id: 7 })
            store.plans.set(7, plan)

            apiMock.apiMealPlanDestroy.mockResolvedValue(undefined)

            await store.deleteObject(plan)

            expect(store.plans.has(7)).toBe(false)
            expect(store.loading).toBe(false)
        })
    })

    describe('createOrUpdate', () => {
        it('calls createObject when id is undefined', async () => {
            const store = useMealPlanStore()
            const plan = makeMealPlan({ id: undefined })
            const created = makeMealPlan({ id: 20 })

            apiMock.apiMealPlanCreate.mockResolvedValue(created)

            await store.createOrUpdate(plan)

            expect(apiMock.apiMealPlanCreate).toHaveBeenCalled()
            expect(apiMock.apiMealPlanUpdate).not.toHaveBeenCalled()
        })

        it('calls updateObject when id is present', async () => {
            const store = useMealPlanStore()
            const plan = makeMealPlan({ id: 3 })

            apiMock.apiMealPlanUpdate.mockResolvedValue(plan)

            await store.createOrUpdate(plan)

            expect(apiMock.apiMealPlanUpdate).toHaveBeenCalled()
            expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()
        })
    })

    // the dishes whose sub-recipes are not planned, for the warning icon on the day list and the calendar
    describe('refreshPrepGaps', () => {
        const inDays = (n: number) => DateTime.now().plus({days: n}).set({hour: 18, minute: 0, second: 0, millisecond: 0}).toJSDate()
        const dish = (id: number, days: number, recipeId = 1) => makeMealPlan({id, recipe: makeRecipeOverview({id: recipeId}), fromDate: inDays(days), toDate: inDays(days)})
        const syrup = {id: 2, name: 'Simple syrup'}

        beforeEach(() => {
            apiMock.apiRecipeRelatedList = vi.fn().mockResolvedValue([syrup])
            apiMock.apiMealPlanList = vi.fn().mockResolvedValue({results: []})
        })

        it('lists what is missing for a dish', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))

            await store.refreshPrepGaps()

            expect(store.prepGaps.get(10)).toEqual(['Simple syrup'])
        })

        it('looks for the sub-recipes on the plan once, from today up to the last dish', async () => {
            const store = useMealPlanStore()
            apiMock.apiRecipeRelatedList.mockImplementation(({id}: any) => Promise.resolve(id === 1 ? [syrup] : [{id: 3, name: 'Lime cordial'}]))
            store.plans.set(10, dish(10, 2, 1))
            store.plans.set(11, dish(11, 4, 5))

            await store.refreshPrepGaps()

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
            expect(apiMock.apiMealPlanList).toHaveBeenCalledWith({recipe: ['2', '3'], fromDate: DateTime.now().toISODate(), toDate: DateTime.now().plus({days: 4}).toISODate(), pageSize: 200})
        })

        it('has no gap for a sub-recipe that is planned in time', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            apiMock.apiMealPlanList.mockResolvedValue({results: [makeMealPlan({id: 50, recipe: makeRecipeOverview({id: 2}), fromDate: inDays(1), toDate: inDays(1)})]})

            await store.refreshPrepGaps()

            expect(store.prepGaps.has(10)).toBe(false)
        })

        it('asks for a recipe\'s sub-recipes only once, however often it looks again', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            store.plans.set(11, dish(11, 3))

            await store.refreshPrepGaps()
            await store.refreshPrepGaps()

            expect(apiMock.apiRecipeRelatedList).toHaveBeenCalledTimes(1)
        })

        it('asks nothing when no dish is coming up', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, -3))
            store.plans.set(11, makeMealPlan({id: 11, recipe: undefined, title: 'Dinner out'}))

            await store.refreshPrepGaps()

            expect(apiMock.apiRecipeRelatedList).not.toHaveBeenCalled()
            expect(apiMock.apiMealPlanList).not.toHaveBeenCalled()
            expect(store.prepGaps.size).toBe(0)
        })

        it('forgets a gap once the dish is gone', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            await store.refreshPrepGaps()
            store.plans.delete(10)

            await store.refreshPrepGaps()

            expect(store.prepGaps.size).toBe(0)
        })

        it('names the food a dish is missing, asked for from today up to the last dish', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            store.plans.set(11, dish(11, 4, 5))
            apiMock.apiMealPlanReadinessRetrieve = vi.fn().mockResolvedValue({plans: [{id: 10, missingFoods: ['Anchovy']}, {id: 11, missingFoods: []}], preparedRecipeIds: []})

            await store.refreshPrepGaps()

            expect(apiMock.apiMealPlanReadinessRetrieve).toHaveBeenCalledTimes(1)
            expect(apiMock.apiMealPlanReadinessRetrieve).toHaveBeenCalledWith({fromDate: DateTime.now().toISODate(), toDate: DateTime.now().plus({days: 4}).toISODate()})
            expect(store.missingFoods.get(10)).toEqual(['Anchovy'])
            expect(store.missingFoods.has(11)).toBe(false)
        })

        it('keeps the ids of the missing foods, in the order of their names, beside the names', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            apiMock.apiMealPlanReadinessRetrieve = vi.fn().mockResolvedValue({plans: [{id: 10, missingFoods: ['Anchovy', 'Zucchini'], missingFoodIds: [7, 3]}], preparedRecipeIds: []})

            await store.refreshPrepGaps()

            expect(store.missingFoodIds.get(10)).toEqual([7, 3])
        })

        it('keeps the sub-recipes that are not planned (id and name) beside their names', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            apiMock.apiRecipeRelatedList = vi.fn().mockResolvedValue([{id: 2, name: 'Simple syrup'}])
            apiMock.apiMealPlanReadinessRetrieve = vi.fn().mockResolvedValue({plans: [], preparedRecipeIds: []})

            await store.refreshPrepGaps()

            expect(store.prepGaps.get(10)).toEqual(['Simple syrup'])
            expect(store.prepGapSubs.get(10)).toEqual([{id: 2, name: 'Simple syrup'}])
        })

        it('has no gap for a sub-recipe whose food is on hand', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            apiMock.apiMealPlanReadinessRetrieve = vi.fn().mockResolvedValue({plans: [{id: 10, missingFoods: []}], preparedRecipeIds: [2]})

            await store.refreshPrepGaps()

            expect(store.prepGaps.has(10)).toBe(false)
        })

        const entry = (id: number, relatedRecipes: {id: number, name: string}[]) => ({id, missingFoods: [], missingFoodIds: [], relatedRecipes})

        it('takes the sub-recipes of the dishes from the readiness, without asking for each recipe', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2, 1))
            store.plans.set(11, dish(11, 3, 5))
            apiMock.apiRecipeRelatedList = vi.fn().mockResolvedValue([{id: 99, name: 'Not asked for'}])
            apiMock.apiMealPlanReadinessRetrieve = vi.fn().mockResolvedValue({plans: [entry(10, [syrup]), entry(11, [{id: 3, name: 'Lime cordial'}])], preparedRecipeIds: []})

            await store.refreshPrepGaps()

            expect(apiMock.apiRecipeRelatedList).not.toHaveBeenCalled()
            expect(store.prepGaps.get(10)).toEqual(['Simple syrup'])
            expect(store.prepGaps.get(11)).toEqual(['Lime cordial'])
        })

        it('asks for the sub-recipes of a recipe the readiness did not cover, and only of that one', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2, 1))
            store.plans.set(11, dish(11, 3, 5))
            apiMock.apiRecipeRelatedList = vi.fn().mockResolvedValue([{id: 3, name: 'Lime cordial'}])
            apiMock.apiMealPlanReadinessRetrieve = vi.fn().mockResolvedValue({plans: [entry(10, [syrup])], preparedRecipeIds: []})

            await store.refreshPrepGaps()

            expect(apiMock.apiRecipeRelatedList).toHaveBeenCalledTimes(1)
            expect(apiMock.apiRecipeRelatedList).toHaveBeenCalledWith({id: 5})
            expect(store.prepGaps.get(10)).toEqual(['Simple syrup'])
            expect(store.prepGaps.get(11)).toEqual(['Lime cordial'])
        })

        it('follows the readiness each time: a sub-recipe taken out of a recipe stops being a gap', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            apiMock.apiMealPlanReadinessRetrieve = vi.fn()
                .mockResolvedValueOnce({plans: [entry(10, [syrup])], preparedRecipeIds: []})
                .mockResolvedValueOnce({plans: [entry(10, [])], preparedRecipeIds: []})

            await store.refreshPrepGaps()
            expect(store.prepGaps.get(10)).toEqual(['Simple syrup'])
            await store.refreshPrepGaps()

            expect(store.prepGaps.has(10)).toBe(false)
        })

        it('does not let a slower, older look overwrite what a newer one has found', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            let finishOlder!: (value: any) => void
            apiMock.apiMealPlanReadinessRetrieve = vi.fn()
                .mockReturnValueOnce(new Promise(resolve => { finishOlder = resolve }))
                .mockResolvedValueOnce({plans: [entry(10, [])], preparedRecipeIds: []})

            const older = store.refreshPrepGaps()
            await store.refreshPrepGaps()
            finishOlder({plans: [entry(10, [syrup])], preparedRecipeIds: []})
            await older

            expect(store.prepGaps.has(10)).toBe(false)
            expect(await store.relatedOf(1)).toEqual([])
        })

        it('keeps the not-planned gaps when the readiness lookup fails, and names no missing food', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            apiMock.apiMealPlanReadinessRetrieve = vi.fn().mockRejectedValue(new Error('offline'))

            await store.refreshPrepGaps()

            expect(store.prepGaps.get(10)).toEqual(['Simple syrup'])
            expect(store.missingFoods.size).toBe(0)
        })

        it('stays quiet when the lookup fails: no gaps and no error message', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            apiMock.apiRecipeRelatedList.mockRejectedValue(new Error('offline'))

            await expect(store.refreshPrepGaps()).resolves.toBeUndefined()

            expect(store.prepGaps.size).toBe(0)
        })
    })
    // The plans a recipe already has, asked for once for all the sub-recipes of a dish and kept, so the warnings and the Prep section
    // (which both need them) do not each ask, and moving a dish to another day does not ask again for what is already known.
    describe('the plans of recipes', () => {
        const inDays = (n: number) => DateTime.now().plus({days: n}).set({hour: 18, minute: 0, second: 0, millisecond: 0}).toJSDate()
        const planOf = (id: number, recipeId: number, days: number) => makeMealPlan({id, recipe: makeRecipeOverview({id: recipeId}), fromDate: inDays(days), toDate: inDays(days)})
        const ids = (plans: any[] | undefined) => plans?.map(p => p.id)

        beforeEach(() => {
            apiMock.apiMealPlanList = vi.fn().mockResolvedValue({results: [], next: null})
            apiMock.apiRecipeRelatedList = vi.fn().mockResolvedValue([{id: 2, name: 'Simple syrup'}])
        })

        it('asks once for all the recipes, and hands each its own plans', async () => {
            apiMock.apiMealPlanList.mockResolvedValue({results: [planOf(50, 2, 1), planOf(51, 3, 2), planOf(52, 2, 3)], next: null})
            const store = useMealPlanStore()

            const planned = await store.plannedFor([2, 3, 4], inDays(0), inDays(3))

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
            expect(apiMock.apiMealPlanList).toHaveBeenCalledWith({recipe: ['2', '3', '4'], fromDate: DateTime.now().toISODate(), toDate: DateTime.now().plus({days: 3}).toISODate(), pageSize: 200})
            expect(ids(planned.get(2))).toEqual([50, 52])
            expect(ids(planned.get(3))).toEqual([51])
            expect(ids(planned.get(4))).toEqual([])
        })

        it('keeps to the days asked for, in date order', async () => {
            apiMock.apiMealPlanList.mockResolvedValue({results: [planOf(52, 2, 3), planOf(49, 2, -2), planOf(50, 2, 1), planOf(53, 2, 6)], next: null})
            const store = useMealPlanStore()

            const planned = await store.plannedFor([2], inDays(0), inDays(3))

            expect(ids(planned.get(2))).toEqual([50, 52])
        })

        it('follows the pages', async () => {
            apiMock.apiMealPlanList
                .mockResolvedValueOnce({results: [planOf(50, 2, 1)], next: 'more'})
                .mockResolvedValueOnce({results: [planOf(51, 2, 2)], next: null})
            const store = useMealPlanStore()

            const planned = await store.plannedFor([2], inDays(0), inDays(3))

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
            expect(apiMock.apiMealPlanList.mock.calls[1][0]).toMatchObject({page: 2})
            expect(ids(planned.get(2))).toEqual([50, 51])
        })

        it('does not ask again for days it already has', async () => {
            apiMock.apiMealPlanList.mockResolvedValue({results: [planOf(50, 2, 2)], next: null})
            const store = useMealPlanStore()
            await store.plannedFor([2], inDays(0), inDays(3))

            const again = await store.plannedFor([2], inDays(0), inDays(3))
            const narrower = await store.plannedFor([2], inDays(0), inDays(1))

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
            expect(ids(again.get(2))).toEqual([50])
            expect(ids(narrower.get(2))).toEqual([])  // the plan is on day 2, outside the narrower stretch
        })

        it('asks once more, over the wider stretch, when later days are wanted', async () => {
            apiMock.apiMealPlanList.mockResolvedValueOnce({results: [planOf(50, 2, 2)], next: null}).mockResolvedValueOnce({results: [planOf(50, 2, 2), planOf(51, 2, 5)], next: null})
            const store = useMealPlanStore()
            await store.plannedFor([2], inDays(0), inDays(3))

            const wider = await store.plannedFor([2], inDays(0), inDays(6))

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
            expect(apiMock.apiMealPlanList.mock.calls[1][0]).toMatchObject({recipe: ['2'], toDate: DateTime.now().plus({days: 6}).toISODate()})
            expect(ids(wider.get(2))).toEqual([50, 51])
        })

        it('asks only for the recipes it does not know yet', async () => {
            const store = useMealPlanStore()
            await store.plannedFor([2], inDays(0), inDays(3))

            await store.plannedFor([2, 3], inDays(0), inDays(3))

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
            expect(apiMock.apiMealPlanList.mock.calls[1][0]).toMatchObject({recipe: ['3']})
        })

        it('lets callers that ask at the same time share one request', async () => {
            const store = useMealPlanStore()

            await Promise.all([store.plannedFor([2], inDays(0), inDays(3)), store.plannedFor([2], inDays(0), inDays(2))])

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
        })

        it('asks again for a recipe whose plans were changed elsewhere, and only for that one', async () => {
            const store = useMealPlanStore()
            await store.plannedFor([2, 3], inDays(0), inDays(3))

            store.invalidateRecipePlans([2])
            await store.plannedFor([2, 3], inDays(0), inDays(3))

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
            expect(apiMock.apiMealPlanList.mock.calls[1][0]).toMatchObject({recipe: ['2']})
        })

        it('takes a plan that was just made or changed without asking', async () => {
            const store = useMealPlanStore()
            await store.plannedFor([2], inDays(0), inDays(3))

            store.upsertRecipePlans([planOf(60, 2, 1)])
            const planned = await store.plannedFor([2], inDays(0), inDays(3))

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
            expect(ids(planned.get(2))).toEqual([60])
        })

        it('takes a deleted plan out', async () => {
            apiMock.apiMealPlanList.mockResolvedValue({results: [planOf(50, 2, 1)], next: null})
            apiMock.apiMealPlanDestroy = vi.fn().mockResolvedValue(undefined)
            const store = useMealPlanStore()
            await store.plannedFor([2], inDays(0), inDays(3))

            await store.deleteObject(planOf(50, 2, 1))
            const planned = await store.plannedFor([2], inDays(0), inDays(3))

            expect(ids(planned.get(2))).toEqual([])
            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
        })

        it('forgets what it knows after a minute, since plans can change elsewhere', async () => {
            vi.useFakeTimers()
            try {
                const store = useMealPlanStore()
                await store.plannedFor([2], inDays(0), inDays(3))

                vi.advanceTimersByTime(30_000)
                await store.plannedFor([2], inDays(0), inDays(3))
                expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)

                vi.advanceTimersByTime(40_000)
                await store.plannedFor([2], inDays(0), inDays(3))
                expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
            } finally {
                vi.useRealTimers()
            }
        })

        it('asks for a recipe\'s sub-recipes once, also when asked at the same time', async () => {
            const store = useMealPlanStore()

            const [first, second] = await Promise.all([store.relatedOf(1), store.relatedOf(1)])
            await store.relatedOf(1)

            expect(apiMock.apiRecipeRelatedList).toHaveBeenCalledTimes(1)
            expect(first).toEqual([{id: 2, name: 'Simple syrup'}])
            expect(second).toEqual(first)
        })

        it('tries again after a failed lookup of the sub-recipes', async () => {
            apiMock.apiRecipeRelatedList = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue([{id: 2, name: 'Simple syrup'}])
            const store = useMealPlanStore()

            await expect(store.relatedOf(1)).rejects.toThrow('offline')

            expect(await store.relatedOf(1)).toEqual([{id: 2, name: 'Simple syrup'}])
        })

        // the warnings and the Prep section need the same plans: after the warnings looked, the Prep section does not look again
        it('shares what the warnings looked up with whoever asks for the same days next', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, makeMealPlan({id: 10, recipe: makeRecipeOverview({id: 1}), fromDate: inDays(2), toDate: inDays(2)}))
            await store.refreshPrepGaps()
            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)

            await store.plannedFor([2], inDays(0), inDays(2))

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
        })
    })

    describe('a load that fails', () => {
        const from = new Date(2026, 10, 26)
        const to = new Date(2026, 10, 29)

        it('is not left loading after a failed refresh, and the same days can be asked for again', async () => {
            const store = useMealPlanStore()
            apiMock.apiMealPlanList.mockRejectedValue(new Error('offline'))

            await store.refreshFromAPI(from, to)
            expect(store.loading).toBe(false)

            store.refreshFromAPI(from, to)
            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
        })

        it('is not left loading after a later page of a range fails', async () => {
            const store = useMealPlanStore()
            apiMock.apiMealPlanList
                .mockResolvedValueOnce({ results: [makeMealPlan({ id: 1 })], next: 'page2' })
                .mockRejectedValueOnce(new Error('offline'))

            await store.loadRange(from, to)

            expect(store.loading).toBe(false)
        })
    })

    // what the screens that show these days ask, to offer a Retry
    describe('failureIn', () => {
        const day = (d: number) => new Date(2026, 10, d)
        const offline = new Error('offline')
        const empty = {results: [], next: null}

        it.each(['loadRange', 'refreshFromAPI'] as const)('reports a failed %s for the days it asked for, and no others', async (method) => {
            const store = useMealPlanStore()
            apiMock.apiMealPlanList.mockRejectedValue(offline)

            await store[method](day(10), day(12))

            expect(store.failureIn(day(10), day(12))).toEqual({error: offline})
            expect(store.failureIn(day(12), day(20))).toEqual({error: offline})
            expect(store.failureIn(day(13), day(20))).toBeUndefined()
        })

        it('forgets a failure for the days a later load brings, and keeps it for the others', async () => {
            const store = useMealPlanStore()
            apiMock.apiMealPlanList.mockRejectedValueOnce(offline).mockResolvedValue(empty)
            await store.loadRange(day(10), day(12))
            expect(store.failureIn(day(10), day(12))).toBeDefined()

            await store.loadRange(day(11), day(15))

            expect(store.failureIn(day(11), day(15))).toBeUndefined()
            expect(store.failureIn(day(10), day(10))).toEqual({error: offline})
        })

        it('has none while the days are being asked for again', async () => {
            const store = useMealPlanStore()
            apiMock.apiMealPlanList.mockRejectedValueOnce(offline).mockReturnValue(new Promise(() => {}))
            await store.loadRange(day(10), day(12))
            expect(store.failureIn(day(10), day(12))).toBeDefined()

            store.loadRange(day(10), day(12))

            expect(store.failureIn(day(10), day(12))).toBeUndefined()
        })

        it('ignores the failure of a load that a newer one of the same days has overtaken', async () => {
            const store = useMealPlanStore()
            let failOlder!: (err: Error) => void
            apiMock.apiMealPlanList.mockReturnValueOnce(new Promise((_, reject) => { failOlder = reject })).mockResolvedValue(empty)
            const older = store.loadRange(day(10), day(12))
            await store.loadRange(day(10), day(11))

            failOlder(offline)
            await older

            expect(store.failureIn(day(10), day(11))).toBeUndefined()
            expect(store.failureIn(day(12), day(12))).toEqual({error: offline})
        })

        it('asks for fresh days again when loadRange is forced, so a failed forced refresh can be retried', async () => {
            const store = useMealPlanStore()
            apiMock.apiMealPlanList.mockResolvedValueOnce(empty).mockRejectedValueOnce(offline).mockResolvedValue(empty)
            await store.loadRange(day(10), day(12))
            await store.refreshFromAPI(day(10), day(12), true)
            expect(store.failureIn(day(10), day(12))).toBeDefined()

            await store.loadRange(day(10), day(12), true)

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(3)
            expect(store.failureIn(day(10), day(12))).toBeUndefined()
        })
    })
})
