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

        it('stays quiet when the lookup fails: no gaps and no error message', async () => {
            const store = useMealPlanStore()
            store.plans.set(10, dish(10, 2))
            apiMock.apiRecipeRelatedList.mockRejectedValue(new Error('offline'))

            await expect(store.refreshPrepGaps()).resolves.toBeUndefined()

            expect(store.prepGaps.size).toBe(0)
        })
    })
})
