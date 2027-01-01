// @vitest-environment node
import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest'
import {setActivePinia, createPinia} from 'pinia'
import {nextTick} from 'vue'
import {makeMealPlan} from '@/__tests__/factories'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

// what the store keeps in local storage, readable and seedable from the tests
const storage = vi.hoisted(() => new Map<string, any>())
// the refs the store got, so a test can change who is signed in while the store is running
const storedRefs = vi.hoisted(() => new Map<string, {value: any}>())

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))
vi.mock('vue-i18n', () => ({useI18n: () => ({t: (key: string) => key})}))
vi.mock('vuetify', async (importOriginal) => ({...(await importOriginal<any>()), useTheme: () => ({change: vi.fn()})}))
vi.mock('vue-router', () => ({useRouter: () => ({push: vi.fn().mockResolvedValue(undefined)})}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))
vi.mock('@vueuse/core', async () => {
    const {ref, watch} = await import('vue')
    return {
        useStorage: (key: string, defaultValue: any) => {
            const stored = ref(storage.has(key) ? storage.get(key) : defaultValue)
            watch(stored, value => storage.set(key, value), {deep: true, flush: 'sync'})
            storedRefs.set(key, stored)
            return stored
        },
    }
})

import {useMealPlanStore} from '@/stores/MealPlanStore'
import {useMessageStore} from '@/stores/MessageStore'
import {ACTIVE_SPACE_KEY, USER_PREFERENCE_KEY} from '@/utils/signedInStorage'
import {FRESH_MS, parseCache, serializeCache} from '@/utils/meal_plan_cache'

const KEY = 'TANDOOR_MEAL_PLAN_CACHE'
const NOW = new Date(2026, 11, 20, 12)
const DEC10 = new Date(2026, 11, 10)
const DEC12 = new Date(2026, 11, 12)
const SPAN = {from: '2026-12-10', to: '2026-12-12'}

function signIn(userId = 5, spaceId = 3) {
    storage.set(USER_PREFERENCE_KEY, {user: {id: userId}})
    storage.set(ACTIVE_SPACE_KEY, {id: spaceId})
}

function keep(plans: any[], spans: any[], owner = '5:3') {
    storage.set(KEY, serializeCache({owner, plans, spans}))
}

const plan = (id: number, day = 10) => makeMealPlan({id, fromDate: new Date(2026, 11, day, 18), toDate: new Date(2026, 11, day, 19)})
const kept = () => parseCache(storage.get(KEY))!
const ids = (store: any) => [...store.plans.keys()].sort()

describe('MealPlanStore keeps what it loaded', () => {
    beforeEach(() => {
        vi.stubGlobal('localStorage', {getItem: () => null, setItem: () => undefined, removeItem: () => undefined}) // the preference store reads device defaults from it
        storage.clear()
        storedRefs.clear()
        setActivePinia(createPinia())
        resetApiMock()
        vi.useFakeTimers({toFake: ['Date']})
        vi.setSystemTime(NOW)
    })
    afterEach(() => vi.useRealTimers())

    it('shows the entries it kept before anything is asked of the server', () => {
        signIn()
        keep([plan(1)], [{...SPAN, at: NOW.getTime()}])

        expect(ids(useMealPlanStore())).toEqual([1])
    })

    it('asks nothing when the days were fetched less than 15 minutes ago, and still shows the entries', async () => {
        signIn()
        keep([plan(1)], [{...SPAN, at: NOW.getTime() - FRESH_MS + 1000}])
        const store = useMealPlanStore()

        await store.refreshFromAPI(DEC10, DEC12)

        expect(apiMock.apiMealPlanList).not.toHaveBeenCalled()
        expect(ids(store)).toEqual([1])
        expect(store.loading).toBe(false)
    })

    it('shows the kept entries at once and asks the server when the days are older, then replaces them', async () => {
        signIn()
        keep([plan(1), plan(2)], [{...SPAN, at: NOW.getTime() - FRESH_MS - 1000}])
        apiMock.apiMealPlanList.mockResolvedValue({results: [plan(2), plan(3)], next: null})
        const store = useMealPlanStore()

        const loading = store.refreshFromAPI(DEC10, DEC12)
        expect(ids(store)).toEqual([1, 2]) // not blanked while the server answers
        await loading

        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
        expect(ids(store)).toEqual([2, 3]) // entry 1 was deleted elsewhere
    })

    it('asks the server and starts empty for days it never loaded', async () => {
        signIn()
        keep([plan(1)], [{from: '2026-06-01', to: '2026-06-02', at: NOW.getTime()}])
        apiMock.apiMealPlanList.mockResolvedValue({results: [plan(4)], next: null})
        const store = useMealPlanStore()

        await store.refreshFromAPI(DEC10, DEC12)

        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
        expect(ids(store)).toEqual([4])
    })

    it('asks the server even for fresh days when told to force', async () => {
        signIn()
        keep([plan(1)], [{...SPAN, at: NOW.getTime()}])
        apiMock.apiMealPlanList.mockResolvedValue({results: [plan(1), plan(9)], next: null})
        const store = useMealPlanStore()

        await store.refreshFromAPI(DEC10, DEC12, true)

        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
        expect(ids(store)).toEqual([1, 9])
    })

    it('loadRange asks nothing for fresh days and adds to the entries when it does ask', async () => {
        signIn()
        keep([plan(1)], [{...SPAN, at: NOW.getTime()}])
        apiMock.apiMealPlanList.mockResolvedValue({results: [plan(5, 15)], next: null})
        const store = useMealPlanStore()

        await store.loadRange(DEC10, DEC12)
        expect(apiMock.apiMealPlanList).not.toHaveBeenCalled()

        await store.loadRange(new Date(2026, 11, 14), new Date(2026, 11, 16))
        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
        expect(ids(store)).toEqual([1, 5])
    })

    it('keeps what it loaded, with the days and the time, for the next visit', async () => {
        signIn()
        apiMock.apiMealPlanList.mockResolvedValue({results: [plan(1), plan(2, 11)], next: null})
        const store = useMealPlanStore()

        await store.refreshFromAPI(DEC10, DEC12)
        await nextTick()

        const saved = kept()
        expect(saved.owner).toBe('5:3')
        expect(saved.plans.map(p => p.id).sort()).toEqual([1, 2])
        expect(saved.plans[0].fromDate).toBeInstanceOf(Date)
        expect(saved.spans).toEqual([{...SPAN, at: NOW.getTime()}])
    })

    it('keeps an entry the editor puts into plans directly, and forgets one it deletes', async () => {
        signIn()
        keep([plan(1)], [{...SPAN, at: NOW.getTime()}])
        const store = useMealPlanStore()

        store.plans.set(7, plan(7, 11))
        await nextTick()
        expect(kept().plans.map(p => p.id).sort()).toEqual([1, 7])

        store.plans.delete(1)
        await nextTick()
        expect(kept().plans.map(p => p.id)).toEqual([7])
    })

    it('invalidateCache keeps the entries shown but makes the next ask go to the server', async () => {
        signIn()
        keep([plan(1)], [{...SPAN, at: NOW.getTime()}])
        apiMock.apiMealPlanList.mockResolvedValue({results: [plan(1), plan(8)], next: null})
        const store = useMealPlanStore()

        store.invalidateCache()
        const loading = store.refreshFromAPI(DEC10, DEC12)
        expect(ids(store)).toEqual([1])
        await loading

        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
        expect(ids(store)).toEqual([1, 8])
    })

    it('does not show entries kept for another user or space', () => {
        signIn(5, 3)
        keep([plan(1)], [{...SPAN, at: NOW.getTime()}], '6:3')

        expect(ids(useMealPlanStore())).toEqual([])
    })

    it.each([
        ['another space', ACTIVE_SPACE_KEY, {id: 4}, '5:4'],
        ['another user', USER_PREFERENCE_KEY, {user: {id: 6}}, '6:3'],
    ])('drops the entries and the fetched days on a switch to %s', async (_name, key, value, owner) => {
        signIn()
        keep([plan(1)], [{...SPAN, at: NOW.getTime()}])
        apiMock.apiMealPlanList.mockResolvedValue({results: [plan(2)], next: null})
        const store = useMealPlanStore()
        expect(ids(store)).toEqual([1])

        storedRefs.get(key)!.value = value
        await nextTick()

        expect(ids(store)).toEqual([])
        expect(kept()).toMatchObject({owner, plans: [], spans: []})
        await store.refreshFromAPI(DEC10, DEC12)
        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
        expect(ids(store)).toEqual([2])
    })

    it('forgets the entries, also the kept ones, on sign-out', async () => {
        signIn()
        keep([plan(1)], [{...SPAN, at: NOW.getTime()}])
        const store = useMealPlanStore()
        expect(ids(store)).toEqual([1])

        storedRefs.get(USER_PREFERENCE_KEY)!.value = {}
        await nextTick()

        expect(ids(store)).toEqual([])
        expect(storage.get(KEY)).toBe('')
    })

    it.each(['loadRange', 'refreshFromAPI'] as const)('a failed %s reports it, keeps the kept entries and asks again next time', async (method) => {
        signIn()
        keep([plan(1)], [{...SPAN, at: NOW.getTime() - FRESH_MS - 1000}])
        const failure = new Error('boom')
        apiMock.apiMealPlanList.mockRejectedValueOnce(failure).mockResolvedValue({results: [plan(2)], next: null})
        const store = useMealPlanStore()

        await store[method](DEC10, DEC12)

        expect(ids(store)).toEqual([1])
        expect(useMessageStore().messages.map(m => [m.msg.title, m.data])).toEqual([['FETCH_ERROR', failure]])

        // new Date objects: refreshFromAPI never answers the same Date objects again after a failure (ledger c443)
        await store[method](new Date(DEC10), new Date(DEC12))
        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
        expect(ids(store)).toEqual([2])
    })

    it('leaves the kept entries as they were when a later page fails', async () => {
        signIn()
        keep([plan(1)], [{...SPAN, at: NOW.getTime() - FRESH_MS - 1000}])
        apiMock.apiMealPlanList.mockResolvedValueOnce({results: [plan(2)], next: 'more'}).mockRejectedValueOnce(new Error('boom'))
        const store = useMealPlanStore()

        await store.refreshFromAPI(DEC10, DEC12)

        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
        expect(ids(store)).toEqual([1])
    })

    it('forgets a failed load when the space changes', async () => {
        signIn()
        apiMock.apiMealPlanList.mockRejectedValue(new Error('boom'))
        const store = useMealPlanStore()
        await store.loadRange(DEC10, DEC12)
        expect(store.failureIn(DEC10, DEC12)).toBeDefined()

        storedRefs.get(ACTIVE_SPACE_KEY)!.value = {id: 4}
        await nextTick()

        expect(store.failureIn(DEC10, DEC12)).toBeUndefined()
    })

    it('does not keep or use anything while it does not know who is signed in', async () => {
        apiMock.apiMealPlanList.mockResolvedValue({results: [plan(1)], next: null})
        const store = useMealPlanStore()

        await store.refreshFromAPI(DEC10, DEC12)
        await nextTick()

        expect(storage.get(KEY) ?? '').toBe('')
        expect(ids(store)).toEqual([1])
    })
})
