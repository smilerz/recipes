import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { watch, nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import { makeShoppingListEntry, makeFoodShopping, makeSupermarketCategory } from '@/__tests__/factories'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key: string) => key }),
}))

vi.mock('vuetify', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vuetify')>()),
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

import { useShoppingStore } from '@/stores/ShoppingStore'
import { useUserPreferenceStore } from '@/stores/UserPreferenceStore'
import { useMessageStore } from '@/stores/MessageStore'

describe('ShoppingStore', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    describe('initial state', () => {
        it('starts uninitialized with empty entries', () => {
            const store = useShoppingStore()
            expect(store.initialized).toBe(false)
            expect(store.entries.size).toBe(0)
            expect(store.totalFoods).toBe(0)
        })
    })

    it('rebuilds the list and the meal plan list without writing to the console', () => {
        const store = useShoppingStore()
        const log = vi.spyOn(console, 'log').mockImplementation(() => {})
        store.selectedMealPlan = 7

        store.updateEntriesStructure()

        expect(log).not.toHaveBeenCalled()
        log.mockRestore()
    })

    describe('refreshFromAPI', () => {
        it('loads entries from API and sets initialized', async () => {
            const store = useShoppingStore()
            const entry = makeShoppingListEntry({ id: 1 })

            apiMock.apiShoppingListEntryList.mockResolvedValue({
                results: [entry],
                count: 1,
                next: null,
            })
            apiMock.apiSupermarketCategoryList.mockResolvedValue({ results: [] })
            apiMock.apiSupermarketList.mockResolvedValue({ results: [] })

            store.refreshFromAPI()

            await vi.waitFor(() => {
                expect(store.initialized).toBe(true)
            })

            expect(store.entries.size).toBe(1)
            expect(store.entries.get(1)).toEqual(entry)
        })

        it('keeps the list that was shown when reloading it fails', async () => {
            const store = useShoppingStore()
            const entry = makeShoppingListEntry({ id: 1 })
            apiMock.apiShoppingListEntryList.mockResolvedValueOnce({results: [entry], count: 1, next: null})
            apiMock.apiSupermarketCategoryList.mockResolvedValue({ results: [] })
            apiMock.apiSupermarketList.mockResolvedValue({ results: [] })
            store.refreshFromAPI()
            await vi.waitFor(() => expect(store.initialized).toBe(true))

            apiMock.apiShoppingListEntryList.mockRejectedValueOnce(new Error('offline'))
            store.refreshFromAPI()
            await flushPromises()

            expect(store.initialized).toBe(true)
            expect(store.entries.get(1)).toEqual(entry)
        })
    })

    describe('createObject', () => {
        it('adds created entry to store', async () => {
            const store = useShoppingStore()
            const entry = makeShoppingListEntry({ id: 42 })

            apiMock.apiShoppingListEntryCreate.mockResolvedValue(entry)

            const result = await store.createObject(entry, false)

            expect(result).toEqual(entry)
            expect(store.entries.get(42)).toEqual(entry)
        })

        it('registers undo when requested', async () => {
            const store = useShoppingStore()
            const entry = makeShoppingListEntry({ id: 42 })

            apiMock.apiShoppingListEntryCreate.mockResolvedValue(entry)

            await store.createObject(entry, true)

            expect(store.undoStack.length).toBe(1)
            expect(store.undoStack[0].type).toBe('CREATE')
        })
    })

    describe('deleteObject', () => {
        it('removes entry from store', async () => {
            const store = useShoppingStore()
            const entry = makeShoppingListEntry({ id: 10 })
            store.entries.set(10, entry)

            apiMock.apiShoppingListEntryDestroy.mockResolvedValue(undefined)

            await store.deleteObject(entry, false)

            expect(store.entries.has(10)).toBe(false)
        })

        // D01: deleting an entry must NOTIFY the displayed structure (entriesByGroup) so the row
        // leaves the screen — not just mutate it in place on a shallowRef (no re-render). The
        // reproducible case: a food with several entries; deleting one takes the size>0 path, which
        // never calls triggerRef, so the display never updates until a full refresh.
        it('notifies entriesByGroup reactivity when deleting one of a food\'s entries (D01)', async () => {
            const store = useShoppingStore()
            const food = makeFoodShopping({ id: 5 })
            const e10 = makeShoppingListEntry({ id: 10, food })
            const e11 = makeShoppingListEntry({ id: 11, food })
            store.entries.set(10, e10)
            store.entries.set(11, e11)
            store.updateEntriesStructure()

            let fired = 0
            const stop = watch(() => store.entriesByGroup, () => { fired++ })

            apiMock.apiShoppingListEntryDestroy.mockResolvedValue(undefined)
            await store.deleteObject(e10, false)
            await nextTick()
            stop()

            expect(fired).toBeGreaterThan(0)
        })
    })

    describe('hasFailedItems', () => {
        it('is true for a tick that failed before, while no run is in progress, false for one only waiting', () => {
            const store = useShoppingStore()
            store.itemCheckSyncQueue.push({ids: [1], checked: true, status: 'waiting'})
            expect(store.hasFailedItems()).toBe(false)

            store.itemCheckSyncQueue.push({ids: [2], checked: true, status: 'waiting_failed_before'})
            expect(store.hasFailedItems()).toBe(true)

            store.itemCheckSyncQueue.splice(1, 1, {ids: [2], checked: true, status: 'syncing_failed_before'})
            expect(store.hasFailedItems()).toBe(true)
        })
    })

    describe('getEntriesStructure', () => {
        it('sorts categories alphabetically on the fallback (no-selected-supermarket) branch', async () => {
            // shopping_selected_supermarket defaults to null, so this always hits the
            // fallback branch (the one that lost its .sort() call) regardless of grouping mode.
            const store = useShoppingStore()
            const entries = [
                makeShoppingListEntry({id: 1, food: makeFoodShopping({id: 1, supermarketCategory: makeSupermarketCategory({name: 'Zucchini'})})}),
                makeShoppingListEntry({id: 2, food: makeFoodShopping({id: 2, supermarketCategory: makeSupermarketCategory({name: 'Apples'})})}),
                makeShoppingListEntry({id: 3, food: makeFoodShopping({id: 3, supermarketCategory: makeSupermarketCategory({name: 'Mangoes'})})}),
            ]
            apiMock.apiShoppingListEntryList.mockResolvedValue({results: entries, count: 3, next: null})
            apiMock.apiSupermarketCategoryList.mockResolvedValue({results: []})
            apiMock.apiSupermarketList.mockResolvedValue({results: []})

            store.refreshFromAPI()
            await vi.waitFor(() => { expect(store.initialized).toBe(true) })

            const structure = store.getEntriesStructure()
            expect(structure.map(c => c.name)).toEqual(['Apples', 'Mangoes', 'Zucchini'])
        })
    })

    describe('loadShoppingLists', () => {
        it('loads shopping lists from API', async () => {
            const store = useShoppingStore()
            apiMock.apiShoppingListList.mockResolvedValue({
                results: [{ id: 1, name: 'Weekly' }],
            })

            store.loadShoppingLists()

            await vi.waitFor(() => {
                expect(store.shoppingLists.length).toBe(1)
            })
        })
    })

    // Batch actions on a selection: each entry is saved on its own (there is no bulk amount endpoint).
    describe('scaleEntries', () => {
        beforeEach(() => {
            apiMock.apiShoppingListEntryUpdate.mockImplementation(async ({ shoppingListEntry }: any) => shoppingListEntry)
        })

        it('multiplies the amount of every entry and saves each one', async () => {
            const store = useShoppingStore()
            const a = makeShoppingListEntry({ id: 1, amount: 2 })
            const b = makeShoppingListEntry({ id: 2, amount: 3 })

            await store.scaleEntries([a, b], 2, false)

            expect(apiMock.apiShoppingListEntryUpdate).toHaveBeenCalledWith({ id: 1, shoppingListEntry: expect.objectContaining({ amount: 4 }) })
            expect(apiMock.apiShoppingListEntryUpdate).toHaveBeenCalledWith({ id: 2, shoppingListEntry: expect.objectContaining({ amount: 6 }) })
        })

        it('rebuilds the grouped list so the lines show the new amounts, and again when undone', async () => {
            const store = useShoppingStore()
            const a = makeShoppingListEntry({ id: 1, amount: 2, food: makeFoodShopping({ id: 5 }) })
            store.entries.set(1, a)
            store.updateEntriesStructure()
            const before = store.entriesByGroup

            await store.scaleEntries([a], 2, true)
            const afterScale = store.entriesByGroup
            expect(afterScale).not.toBe(before)

            store.undoChange()
            expect(store.entriesByGroup).not.toBe(afterScale)
        })

        it('registers an undo that restores the exact original amounts', async () => {
            const store = useShoppingStore()
            const a = makeShoppingListEntry({ id: 1, amount: 0.3 })

            await store.scaleEntries([a], 3, true)
            expect(store.undoStack.length).toBe(1)
            expect(store.undoStack[0].type).toBe('SCALE')

            apiMock.apiShoppingListEntryUpdate.mockClear()
            store.undoChange()
            await vi.waitFor(() => {
                expect(apiMock.apiShoppingListEntryUpdate).toHaveBeenCalledWith({ id: 1, shoppingListEntry: expect.objectContaining({ amount: 0.3 }) })
            })
        })
    })

    // The screen reads the grouped list, which is only rebuilt on request. Postponing used to update the
    // entries but never rebuild it, so postponed items stayed visible although delayed items are hidden.
    describe('delayEntries', () => {
        const foodsShown = (store: ReturnType<typeof useShoppingStore>) => store.entriesByGroup.reduce((n, c) => n + c.foods.size, 0)

        beforeEach(() => {
            const settings = useUserPreferenceStore().deviceSettings
            settings.shopping_show_delayed_entries = false
            settings.shopping_show_checked_entries = false
            useUserPreferenceStore().userSettings.defaultDelay = 4
            apiMock.apiShoppingListEntryUpdate.mockImplementation(async ({ shoppingListEntry }: any) => shoppingListEntry)
        })

        it('takes postponed entries out of the grouped list right away when delayed entries are hidden', () => {
            const store = useShoppingStore()
            const entry = makeShoppingListEntry({ id: 1, food: makeFoodShopping({ id: 5 }) })
            store.entries.set(1, entry)
            store.updateEntriesStructure()
            expect(foodsShown(store)).toBe(1)

            store.delayEntries([entry], true, false)

            expect(foodsShown(store)).toBe(0)
        })

        it('brings them back when the postponement is undone', () => {
            const store = useShoppingStore()
            const entry = makeShoppingListEntry({ id: 1, food: makeFoodShopping({ id: 5 }) })
            store.entries.set(1, entry)
            store.updateEntriesStructure()

            store.delayEntries([entry], true, true)
            expect(foodsShown(store)).toBe(0)

            store.undoChange()
            expect(foodsShown(store)).toBe(1)
        })
    })

    // History: undo steps back through the actions; a note such as "added to the pantry" is listed but cannot
    // be undone, so it stays put and is skipped.
    describe('undo history', () => {
        const delayed = (e: any) => e.delayUntil && e.delayUntil.getFullYear() > 1970

        beforeEach(() => {
            apiMock.apiShoppingListEntryUpdate.mockImplementation(async ({ shoppingListEntry }: any) => shoppingListEntry)
        })

        it('canUndo ignores notes that cannot be undone', () => {
            const store = useShoppingStore()
            expect(store.canUndo).toBe(false)

            store.registerNote('PANTRY_ADD', 3)
            expect(store.undoStack.length).toBe(1)
            expect(store.canUndo).toBe(false)

            store.undoStack.push({ type: 'DELAY', entries: [] } as any)
            expect(store.canUndo).toBe(true)
        })

        it('undoChange undoes the newest undoable action and leaves a note in place', () => {
            const store = useShoppingStore()
            const e = makeShoppingListEntry({ id: 1, delayUntil: new Date(Date.now() + 3600_000) })
            store.entries.set(1, e)
            store.undoStack.push({ type: 'DELAY', entries: [e] } as any)
            store.registerNote('PANTRY_ADD', 3)

            store.undoChange()

            expect(delayed(e)).toBe(false)
            expect(store.undoStack.map(i => i.type)).toEqual(['PANTRY_ADD'])
        })

        it('undoUntil steps back through the chosen action, newest first, skipping notes', () => {
            const store = useShoppingStore()
            const a = makeShoppingListEntry({ id: 1, delayUntil: new Date(Date.now() + 3600_000) })
            const b = makeShoppingListEntry({ id: 2, delayUntil: new Date(Date.now() + 3600_000) })
            const c = makeShoppingListEntry({ id: 3, delayUntil: new Date(Date.now() + 3600_000) })
            ;[a, b, c].forEach(e => store.entries.set(e.id!, e))
            store.undoStack.push({ type: 'DELAY', entries: [a] } as any)   // 0
            store.undoStack.push({ type: 'DELAY', entries: [b] } as any)   // 1
            store.registerNote('PANTRY_ADD', 2)                            // 2
            store.undoStack.push({ type: 'DELAY', entries: [c] } as any)   // 3

            store.undoUntil(1)

            expect(delayed(c)).toBe(false)
            expect(delayed(b)).toBe(false)
            expect(delayed(a)).toBe(true)
            expect(store.undoStack.map(i => i.type)).toEqual(['DELAY', 'PANTRY_ADD'])
        })

        it('undoUntil on a note changes nothing', () => {
            const store = useShoppingStore()
            const a = makeShoppingListEntry({ id: 1, delayUntil: new Date(Date.now() + 3600_000) })
            store.entries.set(1, a)
            store.registerNote('PANTRY_ADD', 2)
            store.undoStack.push({ type: 'DELAY', entries: [a] } as any)

            store.undoUntil(0)

            expect(delayed(a)).toBe(true)
            expect(store.undoStack.length).toBe(2)
        })

        it('undoes adding lists by removing only the lists each entry gained', async () => {
            const store = useShoppingStore()
            const weekly = { id: 5, name: 'Weekly' } as any
            const party = { id: 6, name: 'Party' } as any
            const a = makeShoppingListEntry({ id: 1, shoppingLists: [weekly] })
            const b = makeShoppingListEntry({ id: 2, shoppingLists: [] })
            apiMock.apiShoppingListEntryBulkCreate.mockResolvedValue({})

            await store.addEntriesToShoppingLists([a, b], [weekly, party], true)
            expect(store.undoStack.at(-1)!.type).toBe('LISTS')

            apiMock.apiShoppingListEntryBulkCreate.mockClear()
            store.undoChange()

            await vi.waitFor(() => {
                expect(apiMock.apiShoppingListEntryBulkCreate).toHaveBeenCalledWith({ shoppingListEntryBulk: { ids: [2], shoppingListsRemove: [5] } })
                expect(apiMock.apiShoppingListEntryBulkCreate).toHaveBeenCalledWith({ shoppingListEntryBulk: { ids: [1, 2], shoppingListsRemove: [6] } })
            })
            expect(a.shoppingLists!.map(l => l.id)).toEqual([5])
            expect(b.shoppingLists!.map(l => l.id)).toEqual([])
        })

        it('undoes a category change by restoring each food\'s previous category', async () => {
            const store = useShoppingStore()
            const produce = makeSupermarketCategory({ id: 1, name: 'Produce' })
            const dairy = makeSupermarketCategory({ id: 2, name: 'Dairy' })
            const baking = makeSupermarketCategory({ id: 3, name: 'Baking' })
            const f1 = makeFoodShopping({ id: 10, supermarketCategory: produce })
            const f2 = makeFoodShopping({ id: 11, supermarketCategory: dairy })
            const f3 = makeFoodShopping({ id: 12, supermarketCategory: undefined })
            const line = (f: any, id: number) => ({ food: f, entries: new Map([[id, makeShoppingListEntry({ id, food: f })]]) }) as any
            apiMock.apiFoodBatchUpdateUpdate.mockResolvedValue({})

            store.updateCategories([line(f1, 1), line(f2, 2), line(f3, 3)], baking, true)
            expect(f1.supermarketCategory).toBe(baking)
            expect(store.undoStack.at(-1)!.type).toBe('CATEGORY')

            apiMock.apiFoodBatchUpdateUpdate.mockClear()
            store.undoChange()

            expect(f1.supermarketCategory).toBe(produce)
            expect(f2.supermarketCategory).toBe(dairy)
            expect(f3.supermarketCategory).toBeUndefined()
            await vi.waitFor(() => {
                expect(apiMock.apiFoodBatchUpdateUpdate).toHaveBeenCalledWith({ foodBatchUpdate: { foods: [10], category: 1 } })
                expect(apiMock.apiFoodBatchUpdateUpdate).toHaveBeenCalledWith({ foodBatchUpdate: { foods: [11], category: 2 } })
                expect(apiMock.apiFoodBatchUpdateUpdate).toHaveBeenCalledWith({ foodBatchUpdate: { foods: [12], category: null } })
            })
        })
    })

    // Moving a food to other lists (the item dialog) replaces its lists; that is part of the history too.
    describe('updateEntryShoppingLists', () => {
        const weekly = { id: 5, name: 'Weekly' } as any
        const party = { id: 6, name: 'Party' } as any

        beforeEach(() => {
            apiMock.apiShoppingListEntryBulkCreate.mockResolvedValue({})
        })

        it('sets the lists in one bulk call and registers an undo that restores each entry\'s previous lists', async () => {
            const store = useShoppingStore()
            const a = makeShoppingListEntry({ id: 1, shoppingLists: [weekly] })
            const b = makeShoppingListEntry({ id: 2, shoppingLists: [] })

            await store.updateEntryShoppingLists([a, b], [party], true)

            expect(apiMock.apiShoppingListEntryBulkCreate).toHaveBeenCalledWith({ shoppingListEntryBulk: { ids: [1, 2], shoppingListsSet: [6] } })
            expect(a.shoppingLists!.map(l => l.id)).toEqual([6])
            expect(store.undoStack.at(-1)!.type).toBe('LISTS_SET')

            apiMock.apiShoppingListEntryBulkCreate.mockClear()
            store.undoChange()

            await vi.waitFor(() => {
                expect(apiMock.apiShoppingListEntryBulkCreate).toHaveBeenCalledWith({ shoppingListEntryBulk: { ids: [1], shoppingListsSet: [5] } })
                expect(apiMock.apiShoppingListEntryBulkCreate).toHaveBeenCalledWith({ shoppingListEntryBulk: { ids: [2], shoppingListsRemoveAll: true } })
            })
            expect(a.shoppingLists!.map(l => l.id)).toEqual([5])
            expect(b.shoppingLists!.map(l => l.id)).toEqual([])
        })

        it('clearing the lists removes them all (an empty set is ignored by the server)', async () => {
            const store = useShoppingStore()
            const a = makeShoppingListEntry({ id: 1, shoppingLists: [weekly] })

            await store.updateEntryShoppingLists([a], [], false)

            expect(apiMock.apiShoppingListEntryBulkCreate).toHaveBeenCalledWith({ shoppingListEntryBulk: { ids: [1], shoppingListsRemoveAll: true } })
            expect(a.shoppingLists).toEqual([])
        })

        it('registers no undo unless asked to', async () => {
            const store = useShoppingStore()
            await store.updateEntryShoppingLists([makeShoppingListEntry({ id: 1 })], [party])
            expect(store.undoStack.length).toBe(0)
        })
    })

    describe('addEntriesToShoppingLists', () => {
        it('adds the lists through the bulk endpoint and keeps the lists an entry is already on', async () => {
            const store = useShoppingStore()
            const weekly = { id: 5, name: 'Weekly' } as any
            const party = { id: 6, name: 'Party' } as any
            const a = makeShoppingListEntry({ id: 1, shoppingLists: [weekly] })
            const b = makeShoppingListEntry({ id: 2, shoppingLists: [] })
            apiMock.apiShoppingListEntryBulkCreate.mockResolvedValue({})

            await store.addEntriesToShoppingLists([a, b], [weekly, party])

            expect(apiMock.apiShoppingListEntryBulkCreate).toHaveBeenCalledWith({ shoppingListEntryBulk: { ids: [1, 2], shoppingListsAdd: [5, 6] } })
            expect(a.shoppingLists!.map(l => l.id)).toEqual([5, 6])
            expect(b.shoppingLists!.map(l => l.id)).toEqual([5, 6])
        })
    })
})

describe('ShoppingStore sync queue and paging', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })
    afterEach(() => vi.useRealTimers())

    const sentIds = () => apiMock.apiShoppingListEntryBulkCreate.mock.calls.map((c: any[]) => c[0].shoppingListEntryBulk.ids)

    // the queue was cut by the position an entry had when it was sent, so a later one could be lost or stay and be sent again
    it('sends each queued tick once and empties the queue', async () => {
        vi.useFakeTimers()
        apiMock.apiShoppingListEntryBulkCreate.mockResolvedValue({timestamp: new Date()})
        const store = useShoppingStore()
        store.setEntriesCheckedState([makeShoppingListEntry({id: 1})], true, false)
        store.setEntriesCheckedState([makeShoppingListEntry({id: 2})], true, false)

        await vi.advanceTimersByTimeAsync(2000)

        expect(sentIds()).toEqual([[1], [2]])
        expect(store.itemCheckSyncQueue).toHaveLength(0)
    })

    it('does not send again what is still on its way when more is ticked', async () => {
        vi.useFakeTimers()
        let finishFirst: () => void = () => {}
        apiMock.apiShoppingListEntryBulkCreate
            .mockImplementationOnce(() => new Promise<any>(resolve => finishFirst = () => resolve({timestamp: new Date()})))
            .mockResolvedValue({timestamp: new Date()})
        const store = useShoppingStore()
        store.setEntriesCheckedState([makeShoppingListEntry({id: 1})], true, false)
        await vi.advanceTimersByTimeAsync(200)
        store.setEntriesCheckedState([makeShoppingListEntry({id: 4})], true, false)
        await vi.advanceTimersByTimeAsync(200)

        finishFirst()
        await vi.advanceTimersByTimeAsync(2000)

        expect(sentIds()).toEqual([[1], [4]])
        expect(store.itemCheckSyncQueue).toHaveLength(0)
    })

    // the view shows placeholders until the list is initialized, so a failed later page must not hide the others
    it('shows the pages that did load when another one fails', async () => {
        const store = useShoppingStore()
        apiMock.apiShoppingListEntryList.mockImplementation(async ({page}: any) => {
            if (page === 2) throw new Error('boom')
            return {results: [makeShoppingListEntry({id: page})], count: 150, next: page < 3 ? 'more' : null}
        })
        apiMock.apiSupermarketCategoryList.mockResolvedValue({results: []})
        apiMock.apiSupermarketList.mockResolvedValue({results: []})

        store.refreshFromAPI()
        await flushPromises()

        expect(store.initialized).toBe(true)
        expect([...store.entries.keys()].sort()).toEqual([1, 3])
    })

    it('keeps the shown entries and the time of the last full load when a later page of a reload fails', async () => {
        const store = useShoppingStore()
        apiMock.apiSupermarketCategoryList.mockResolvedValue({results: []})
        apiMock.apiSupermarketList.mockResolvedValue({results: []})
        apiMock.apiShoppingListEntryList.mockImplementation(async ({page}: any) => ({results: [makeShoppingListEntry({id: page})], count: 150, next: page < 3 ? 'more' : null}))
        store.refreshFromAPI()
        await flushPromises()
        const loadedAt = new Date(Date.UTC(2026, 0, 1))
        store.autoSyncLastTimestamp = loadedAt

        apiMock.apiShoppingListEntryList.mockImplementation(async ({page}: any) => {
            if (page === 2) throw new Error('boom')
            return {results: [makeShoppingListEntry({id: page})], count: 150, next: page < 3 ? 'more' : null}
        })
        store.refreshFromAPI()
        await flushPromises()

        expect([...store.entries.keys()].sort()).toEqual([1, 2, 3])
        expect(store.autoSyncLastTimestamp).toEqual(loadedAt)
    })

    it('goes back to the time of the last full load when a load fails', async () => {
        const store = useShoppingStore()
        const loadedAt = new Date(Date.UTC(2026, 0, 1))
        store.autoSyncLastTimestamp = loadedAt
        apiMock.apiShoppingListEntryList.mockRejectedValue(new Error('offline'))
        apiMock.apiSupermarketCategoryList.mockResolvedValue({results: []})
        apiMock.apiSupermarketList.mockResolvedValue({results: []})

        store.refreshFromAPI()
        await flushPromises()

        expect(store.autoSyncLastTimestamp).toEqual(loadedAt)
    })

    it('asks for at most four pages at once', async () => {
        vi.useFakeTimers()
        let open = 0
        let most = 0
        apiMock.apiShoppingListEntryList.mockImplementation(async ({page}: any) => {
            most = Math.max(most, ++open)
            await new Promise(resolve => setTimeout(resolve, 10))
            open--
            return {results: [makeShoppingListEntry({id: page})], count: 1000, next: page < 20 ? 'more' : null}
        })
        apiMock.apiSupermarketCategoryList.mockResolvedValue({results: []})
        apiMock.apiSupermarketList.mockResolvedValue({results: []})
        const store = useShoppingStore()

        store.refreshFromAPI()
        await vi.advanceTimersByTimeAsync(1000)

        expect(most).toBe(4)
        expect(store.entries.size).toBe(20)
    })

    it('holds later ticks back while offline, so they arrive in order', async () => {
        vi.useFakeTimers()
        apiMock.apiShoppingListEntryBulkCreate
            .mockRejectedValueOnce(Object.assign(new Error('offline'), {name: 'FetchError'}))
            .mockResolvedValue({timestamp: new Date()})
        const store = useShoppingStore()
        store.setEntriesCheckedState([makeShoppingListEntry({id: 1})], true, false)
        store.setEntriesCheckedState([makeShoppingListEntry({id: 2})], true, false)

        await vi.advanceTimersByTimeAsync(200)
        expect(sentIds()).toEqual([[1]])

        await vi.advanceTimersByTimeAsync(2000)
        expect(sentIds()).toEqual([[1], [1], [2]])
        expect(store.itemCheckSyncQueue).toHaveLength(0)
    })

    it('does not bring back an entry deleted while the queue was being sent', async () => {
        vi.useFakeTimers()
        let finishSecond: () => void = () => {}
        apiMock.apiShoppingListEntryBulkCreate
            .mockResolvedValueOnce({timestamp: new Date()})
            .mockImplementationOnce(() => new Promise<any>(resolve => finishSecond = () => resolve({timestamp: new Date()})))
        apiMock.apiShoppingListEntryDestroy = vi.fn().mockResolvedValue(undefined)
        const store = useShoppingStore()
        const first = makeShoppingListEntry({id: 1})
        store.setEntriesCheckedState([first], true, false)
        store.setEntriesCheckedState([makeShoppingListEntry({id: 2})], true, false)
        await vi.advanceTimersByTimeAsync(200)

        store.deleteObject(first, false)
        await vi.advanceTimersByTimeAsync(0)
        finishSecond()
        await vi.advanceTimersByTimeAsync(0)

        expect([...store.entries.keys()]).toEqual([2])
    })
})

describe('ShoppingStore syncing and food actions', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })
    afterEach(() => vi.useRealTimers())

    const shownCategories = (store: ReturnType<typeof useShoppingStore>) => store.entriesByGroup.map(c => c.name)
    const errors = () => useMessageStore().messages.map(m => m.msg.title)

    describe('autoSync', () => {
        const since = new Date(Date.UTC(2026, 0, 1))
        const answeredAt = new Date(Date.UTC(2026, 0, 2))

        it('asks for what changed since the last time, merges it into the list and remembers when the server answered', async () => {
            const store = useShoppingStore()
            const food = makeFoodShopping({id: 5})
            store.entries.set(1, makeShoppingListEntry({id: 1, amount: 1, food}))
            store.entries.set(2, makeShoppingListEntry({id: 2, amount: 2, food}))
            store.autoSyncLastTimestamp = since
            apiMock.apiShoppingListEntryList.mockResolvedValue({
                timestamp: answeredAt,
                results: [makeShoppingListEntry({id: 2, amount: 7, food}), makeShoppingListEntry({id: 3, amount: 4, food})],
            })

            store.autoSync()
            await flushPromises()

            expect(apiMock.apiShoppingListEntryList.mock.calls).toEqual([[{updatedAfter: since}]])
            expect([...store.entries.values()].map(e => [e.id, e.amount])).toEqual([[1, 1], [2, 7], [3, 4]])
            expect(store.entriesByGroup.flatMap(group => [...group.foods.values()].flatMap((food: any) => [...food.entries.values()].map((e: any) => e.amount)))).toEqual([1, 7, 4])
            expect(store.autoSyncLastTimestamp).toEqual(answeredAt)
            expect(store.currentlyUpdating).toBe(false)
        })

        it.each([
            ['another load is running', (s: any) => { s.currentlyUpdating = true }],
            ['the window has no focus', (s: any) => { s.autoSyncHasFocus = false }],
            ['a tick is waiting after a failure', (s: any) => { s.itemCheckSyncQueue.push({ids: [1], checked: true, status: 'waiting_failed_before'}) }],
        ])('asks nothing while %s', (_name, block) => {
            const store = useShoppingStore()
            apiMock.apiShoppingListEntryList.mockResolvedValue({timestamp: answeredAt, results: []})
            block(store)

            store.autoSync()

            expect(apiMock.apiShoppingListEntryList).not.toHaveBeenCalled()
        })

        it('can run again after a failure, asking from the same time', async () => {
            const store = useShoppingStore()
            store.autoSyncLastTimestamp = since
            apiMock.apiShoppingListEntryList
                .mockRejectedValueOnce(new Error('boom'))
                .mockResolvedValue({timestamp: answeredAt, results: []})

            store.autoSync()
            await flushPromises()
            store.autoSync()
            await flushPromises()

            expect(apiMock.apiShoppingListEntryList.mock.calls).toEqual([[{updatedAfter: since}], [{updatedAfter: since}]])
        })
    })

    describe('setEntriesCheckedState and the queue', () => {
        it('sends all ids of one tick together, takes the server time, and undo sends the opposite', async () => {
            vi.useFakeTimers()
            const stamp = new Date(Date.UTC(2026, 0, 3))
            apiMock.apiShoppingListEntryBulkCreate.mockResolvedValue({timestamp: stamp})
            const store = useShoppingStore()
            const a = makeShoppingListEntry({id: 1, checked: false})
            const b = makeShoppingListEntry({id: 2, checked: false})
            const sent = () => apiMock.apiShoppingListEntryBulkCreate.mock.calls.map((c: any[]) => [c[0].shoppingListEntryBulk.ids, c[0].shoppingListEntryBulk.checked])

            store.setEntriesCheckedState([a, b], true, true)
            expect([a.checked, b.checked]).toEqual([true, true])
            expect(store.undoStack.map(i => i.type)).toEqual(['CHECKED'])
            await vi.advanceTimersByTimeAsync(200)
            expect(sent()).toEqual([[[1, 2], true]])
            expect(store.entries.get(1)!.updatedAt).toEqual(stamp)

            store.undoChange()
            await vi.advanceTimersByTimeAsync(200)

            expect(sent()).toEqual([[[1, 2], true], [[1, 2], false]])
            expect([a.checked, b.checked]).toEqual([false, false])
            expect(store.undoStack).toHaveLength(0)
        })

        it('drops a tick the server refuses, reports it, and still sends the next one', async () => {
            vi.useFakeTimers()
            apiMock.apiShoppingListEntryBulkCreate
                .mockRejectedValueOnce(Object.assign(new Error('refused'), {name: 'ResponseError'}))
                .mockResolvedValue({timestamp: new Date()})
            const store = useShoppingStore()
            store.setEntriesCheckedState([makeShoppingListEntry({id: 1})], true, false)
            store.setEntriesCheckedState([makeShoppingListEntry({id: 2})], true, false)

            await vi.advanceTimersByTimeAsync(2000)

            expect(apiMock.apiShoppingListEntryBulkCreate.mock.calls.map((c: any[]) => c[0].shoppingListEntryBulk.ids)).toEqual([[1], [2]])
            expect(store.itemCheckSyncQueue).toHaveLength(0)
            expect(errors()).toEqual(['UPDATE_ERROR'])
        })
    })

    describe('setFoodIgnoredState', () => {
        it('saves each food once as ignored and ticks its entries off; undo reverses both', async () => {
            vi.useFakeTimers()
            apiMock.apiShoppingListEntryBulkCreate.mockResolvedValue({timestamp: new Date()})
            const saved: [number, unknown][] = []
            apiMock.apiFoodPartialUpdate.mockImplementation(async ({id, patchedFood}: any) => { saved.push([id, patchedFood]) })
            const store = useShoppingStore()
            const salt = makeFoodShopping({id: 10})
            const water = makeFoodShopping({id: 11})
            const entries = [
                makeShoppingListEntry({id: 1, food: salt, checked: false}),
                makeShoppingListEntry({id: 2, food: salt, checked: false}),
                makeShoppingListEntry({id: 3, food: water, checked: false}),
            ]

            store.setFoodIgnoredState(entries, true, true)

            // only the flag: the food here is the shopping list's copy, which may be out of date
            expect(saved).toStrictEqual([[10, {ignoreShopping: true}], [11, {ignoreShopping: true}]])
            expect(entries.map(e => e.checked)).toEqual([true, true, true])
            expect(store.undoStack.map(i => i.type)).toEqual(['IGNORE'])

            saved.length = 0
            store.undoChange()

            expect(saved).toStrictEqual([[10, {ignoreShopping: false}], [11, {ignoreShopping: false}]])
            expect(apiMock.apiFoodUpdate).not.toHaveBeenCalled()
            expect(entries.map(e => e.checked)).toEqual([false, false, false])
            expect(store.undoStack).toHaveLength(0)
        })

        it('reports a food that could not be saved', async () => {
            vi.useFakeTimers()
            apiMock.apiFoodPartialUpdate.mockRejectedValue(new Error('boom'))
            const store = useShoppingStore()

            store.setFoodIgnoredState([makeShoppingListEntry({id: 1, food: makeFoodShopping({id: 10})})], true, false)
            await vi.advanceTimersByTimeAsync(0)

            expect(apiMock.apiFoodPartialUpdate).toHaveBeenCalledTimes(1)
            expect(errors()).toEqual(['UPDATE_ERROR'])
        })
    })

    describe('getAssociatedRecipes', () => {
        it('lists each list recipe of the visible entries once', () => {
            useUserPreferenceStore().deviceSettings.shopping_show_checked_entries = false
            const store = useShoppingStore()
            const soup = {id: 100, name: 'Soup'} as any
            const cake = {id: 200, name: 'Cake'} as any
            const pie = {id: 300, name: 'Pie'} as any
            const add = (id: number, listRecipeData: any, checked = false) => store.entries.set(id, makeShoppingListEntry({id, checked, listRecipe: listRecipeData?.id, listRecipeData}))
            add(1, soup)
            add(2, soup)
            add(3, undefined)
            add(4, cake)
            add(5, pie, true)

            expect(store.getAssociatedRecipes()).toEqual([soup, cake])
        })
    })

    describe('updateCategories', () => {
        const baking = makeSupermarketCategory({id: 3, name: 'Baking'})

        function lineWithEntry(store: ReturnType<typeof useShoppingStore>, id: number, foodId: number) {
            const food = makeFoodShopping({id: foodId, supermarketCategory: makeSupermarketCategory({id: 1, name: 'Produce'})})
            const entry = makeShoppingListEntry({id, food: {...food}})
            store.entries.set(id, entry)
            return {food, entries: new Map([[id, entry]])} as any
        }

        it('moves the foods and their entries to the category and saves them in one call', async () => {
            apiMock.apiFoodBatchUpdateUpdate.mockResolvedValue({})
            const store = useShoppingStore()
            const lines = [lineWithEntry(store, 1, 10), lineWithEntry(store, 2, 11)]
            store.updateEntriesStructure()
            expect(shownCategories(store)).toEqual(['Produce'])

            store.updateCategories(lines, baking)
            await flushPromises()

            expect(shownCategories(store)).toEqual(['Baking'])
            expect(lines.map(l => l.food.supermarketCategory.id)).toEqual([3, 3])
            expect(apiMock.apiFoodBatchUpdateUpdate.mock.calls).toEqual([[{foodBatchUpdate: {foods: [10, 11], category: 3}}]])
            expect(store.undoStack).toHaveLength(0)
            expect(useMessageStore().messages.map(m => m.type)).toEqual(['success'])
        })

        it('reports a failed save', async () => {
            apiMock.apiFoodBatchUpdateUpdate.mockRejectedValue(new Error('boom'))
            const store = useShoppingStore()

            store.updateCategories([lineWithEntry(store, 1, 10)], baking)
            await flushPromises()

            expect(errors()).toEqual(['UPDATE_ERROR'])
        })

        it('saves a cleared category as none', async () => {
            apiMock.apiFoodBatchUpdateUpdate.mockResolvedValue({})
            const store = useShoppingStore()

            store.updateCategories([lineWithEntry(store, 1, 10)], null as any)
            await flushPromises()

            expect(apiMock.apiFoodBatchUpdateUpdate.mock.calls).toEqual([[{foodBatchUpdate: {foods: [10], category: null}}]])
        })
    })
})

describe('ShoppingStore lists longer than one page', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [], count: 0, next: null})
    })

    // 201 rows in two pages, the size the server caps a page at
    const pages = (name: string) => async ({page = 1}: any = {}) => ({
        count: 201,
        results: page === 1 ? Array.from({length: 200}, (_, i) => ({id: i + 1, name: `${name} ${i + 1}`})) : [{id: 201, name: `${name} 201`}],
    })

    it('loads every supermarket category and supermarket', async () => {
        apiMock.apiSupermarketCategoryList.mockImplementation(pages('Category'))
        apiMock.apiSupermarketList.mockImplementation(pages('Market'))
        const store = useShoppingStore()

        store.refreshFromAPI()
        await flushPromises()

        expect(store.supermarketCategories).toHaveLength(201)
        expect(store.supermarkets).toHaveLength(201)
    })

    it('loads every shopping list', async () => {
        apiMock.apiShoppingListList.mockImplementation(pages('List'))
        const store = useShoppingStore()

        store.loadShoppingLists()
        await flushPromises()

        expect(store.shoppingLists).toHaveLength(201)
    })

    it('keeps the answer of the newest load when an older one arrives after it', async () => {
        const answers: ((r: any) => void)[] = []
        const held = () => new Promise<any>(resolve => answers.push(resolve))
        apiMock.apiShoppingListList.mockImplementation(held)
        const store = useShoppingStore()

        store.loadShoppingLists()
        store.loadShoppingLists()
        answers[1]({count: 1, results: [{id: 2, name: 'new'}]})
        await flushPromises()
        answers[0]({count: 1, results: [{id: 1, name: 'old'}]})
        await flushPromises()

        expect(store.shoppingLists.map(l => l.name)).toEqual(['new'])
    })

    it('keeps the categories and supermarkets of the newest refresh', async () => {
        const categories: ((r: any) => void)[] = []
        const markets: ((r: any) => void)[] = []
        apiMock.apiSupermarketCategoryList.mockImplementation(() => new Promise<any>(resolve => categories.push(resolve)))
        apiMock.apiSupermarketList.mockImplementation(() => new Promise<any>(resolve => markets.push(resolve)))
        const store = useShoppingStore()

        // the second refresh can start once the entries of the first are in, while its other answers are still out
        store.refreshFromAPI()
        await flushPromises()
        store.refreshFromAPI()
        await flushPromises()
        for (const [index, name] of [[1, 'new'], [0, 'old']] as const) {
            categories[index]({count: 1, results: [{id: 1, name}]})
            markets[index]({count: 1, results: [{id: 1, name}]})
            await flushPromises()
        }

        expect(store.supermarketCategories.map(c => c.name)).toEqual(['new'])
        expect(store.supermarkets.map(s => s.name)).toEqual(['new'])
    })

    it('reports a later page that fails and keeps what was there', async () => {
        const store = useShoppingStore()
        apiMock.apiShoppingListList.mockResolvedValueOnce({count: 1, results: [{id: 1, name: 'Weekly'}]})
        store.loadShoppingLists()
        await flushPromises()
        apiMock.apiShoppingListList.mockResolvedValueOnce({count: 201, results: [{id: 2, name: 'Other'}]}).mockRejectedValueOnce(new Error('boom'))

        store.loadShoppingLists()
        await flushPromises()

        expect(store.shoppingLists.map(l => l.name)).toEqual(['Weekly'])
        expect(useMessageStore().messages).toHaveLength(1)
    })
})
