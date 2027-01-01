// @vitest-environment node
import {describe, it, expect, beforeEach, vi, afterEach} from 'vitest'
import {computed, nextTick} from 'vue'
import {createPinia, setActivePinia} from 'pinia'

// Mock useI18n (required by MessageStore)
vi.mock('vue-i18n', async () => {
    const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
    return {
        ...actual,
        useI18n: () => ({t: (key: string) => key}),
    }
})

// Mock the OpenAPI layer
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class {},
    ResponseError: class extends Error {
        response: any
        constructor(r: any) { super(); this.response = r }
    },
}))

// Mock GenericModel
const mockList = vi.fn()
const mockMove = vi.fn()
const mockMerge = vi.fn()
const mockRetrieve = vi.fn()

const mockGenericModel = {
    model: {name: 'Food', isTree: true, isMerge: true, icon: 'fa-solid fa-carrot'},
    list: mockList,
    move: mockMove,
    merge: mockMerge,
    retrieve: mockRetrieve,
    api: {},
}

vi.mock('@/types/Models', async () => {
    const actual = await vi.importActual<any>('@/types/Models')
    return {
        ...actual,
        getGenericModelFromString: () => mockGenericModel,
    }
})

vi.mock('@vueuse/core', async () => {
    const {ref} = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({value: false}),
}))

import {useHierarchyTree} from '@/composables/hierarchy/useHierarchyTree'

function makeItem(id: number, name: string, parent: number | null, numchild = 0) {
    return {id, name, parent, numchild} as any
}

describe('useHierarchyTree', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        mockList.mockReset()
        mockMove.mockReset()
        mockMerge.mockReset()
        mockRetrieve.mockReset()
    })
    // also when a test fails before its own call
    afterEach(() => vi.useRealTimers())

    function createTree(editingItem = makeItem(10, 'Produce', null, 3)) {
        return useHierarchyTree({
            model: computed(() => mockGenericModel as any),
            editingItem: computed(() => editingItem),
        })
    }

    describe('loadChildren', () => {
        it('calls list with root param and caches result', async () => {
            const rootItems = [makeItem(1, 'A', null, 2), makeItem(2, 'B', null, 0)]
            mockList.mockResolvedValue({results: rootItems, next: null})

            const tree = createTree()
            await tree.loadChildren(null)

            expect(mockList).toHaveBeenCalledWith(expect.objectContaining({root: 0, page: 1, pageSize: 25}))
            expect(tree.flatTree.value).toHaveLength(2)
            expect(tree.flatTree.value[0].name).toBe('A')
        })

        it('uses root=parentId for non-root nodes', async () => {
            mockList.mockResolvedValue({results: [makeItem(10, 'Child', 5)], next: null})

            const tree = createTree()
            await tree.loadChildren(5)

            expect(mockList).toHaveBeenCalledWith(expect.objectContaining({root: 5}))
        })

        it('does not re-fetch if already cached', async () => {
            mockList.mockResolvedValue({results: [makeItem(1, 'A', null)], next: null})

            const tree = createTree()
            await tree.loadChildren(null)
            await tree.loadChildren(null)

            expect(mockList).toHaveBeenCalledTimes(1)
        })

        it('surfaces an error toast (and clears the loading state) instead of throwing when list() rejects', async () => {
            const {useMessageStore, ErrorMessageType} = await import('@/stores/MessageStore')
            const addErrorSpy = vi.spyOn(useMessageStore(), 'addError')
            mockList.mockRejectedValue(new Error('boom'))

            const tree = createTree()
            await expect(tree.loadChildren(null)).resolves.toBeUndefined()

            expect(addErrorSpy).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, expect.any(Error))
            expect(tree.isLoading(null)).toBe(false)
            // the failed fetch must not be treated as "cached" — a retry should re-fetch
            expect(tree.flatTree.value).toHaveLength(0)
        })
    })

    describe('toggleExpand', () => {
        it('expands a node and loads its children', async () => {
            const rootItems = [makeItem(1, 'A', null, 2)]
            const children = [makeItem(10, 'A1', 1), makeItem(11, 'A2', 1)]
            mockList
                .mockResolvedValueOnce({results: rootItems, next: null})
                .mockResolvedValueOnce({results: children, next: null})

            const tree = createTree()
            await tree.loadChildren(null)
            await tree.toggleExpand(1)

            expect(tree.expandedIds.value.has(1)).toBe(true)
            expect(tree.flatTree.value).toHaveLength(3) // A, A1, A2
            expect(tree.flatTree.value[1].depth).toBe(1)
        })

        it('collapses an expanded node', async () => {
            const rootItems = [makeItem(1, 'A', null, 2)]
            const children = [makeItem(10, 'A1', 1)]
            mockList
                .mockResolvedValueOnce({results: rootItems, next: null})
                .mockResolvedValueOnce({results: children, next: null})

            const tree = createTree()
            await tree.loadChildren(null)
            await tree.toggleExpand(1) // expand
            await tree.toggleExpand(1) // collapse

            expect(tree.expandedIds.value.has(1)).toBe(false)
            expect(tree.flatTree.value).toHaveLength(1) // just A
        })

        it('re-expand uses cache, no re-fetch', async () => {
            const rootItems = [makeItem(1, 'A', null, 2)]
            const children = [makeItem(10, 'A1', 1)]
            mockList
                .mockResolvedValueOnce({results: rootItems, next: null})
                .mockResolvedValueOnce({results: children, next: null})

            const tree = createTree()
            await tree.loadChildren(null)
            await tree.toggleExpand(1)
            await tree.toggleExpand(1) // collapse
            await tree.toggleExpand(1) // re-expand

            expect(mockList).toHaveBeenCalledTimes(2) // root + first expand only
        })
    })

    describe('selectItem', () => {
        it('selects an item', () => {
            const tree = createTree()
            const item = makeItem(1, 'A', null)
            tree.selectItem(item)
            expect(tree.selectedItem.value?.id).toBe(1)
        })

        it('deselects when clicking the same item', () => {
            const tree = createTree()
            const item = makeItem(1, 'A', null)
            tree.selectItem(item)
            tree.selectItem(item)
            expect(tree.selectedItem.value).toBeNull()
        })
    })

    describe('flatTree', () => {
        it('produces correct depth for nested nodes', async () => {
            mockList
                .mockResolvedValueOnce({results: [makeItem(1, 'Root', null, 1)], next: null})
                .mockResolvedValueOnce({results: [makeItem(10, 'Child', 1, 1)], next: null})
                .mockResolvedValueOnce({results: [makeItem(100, 'GrandChild', 10)], next: null})

            const tree = createTree()
            await tree.loadChildren(null)
            await tree.toggleExpand(1)
            await tree.toggleExpand(10)

            expect(tree.flatTree.value.map(n => ({name: n.name, depth: n.depth}))).toEqual([
                {name: 'Root', depth: 0},
                {name: 'Child', depth: 1},
                {name: 'GrandChild', depth: 2},
            ])
        })

        it('sets hasChildren from numchild', async () => {
            mockList.mockResolvedValue({results: [makeItem(1, 'A', null, 3), makeItem(2, 'B', null, 0)], next: null})

            const tree = createTree()
            await tree.loadChildren(null)

            expect(tree.flatTree.value[0].hasChildren).toBe(true)
            expect(tree.flatTree.value[1].hasChildren).toBe(false)
        })
    })

    describe('moveItem', () => {
        it('calls model.move and invalidates caches', async () => {
            mockMove.mockResolvedValue({})
            mockList.mockResolvedValue({results: [], next: null})

            const tree = createTree()
            const item = makeItem(5, 'Garlic', 3)
            await tree.moveItem(item, 10)

            expect(mockMove).toHaveBeenCalledWith(item, 10)

            // both parents are cached now; another move drops both caches and asks for both again
            mockList.mockClear()
            await tree.moveItem(item, 10)

            expect(mockList.mock.calls.map(c => c[0].root)).toEqual([3, 10])
        })

        it('sets operating=true during call, false after', async () => {
            let resolve: Function
            mockMove.mockReturnValue(new Promise(r => { resolve = r }))
            mockList.mockResolvedValue({results: [], next: null})

            const tree = createTree()
            const promise = tree.moveItem(makeItem(1, 'A', null), 5)
            expect(tree.operating.value).toBe(true)

            resolve!({})
            await promise
            expect(tree.operating.value).toBe(false)
        })

        it('updates the selected item\'s own parent field after a successful move, so the drawer does not keep showing the pre-move parent', async () => {
            mockMove.mockResolvedValue({})
            mockList.mockResolvedValue({results: [], next: null})

            const tree = createTree()
            const item = makeItem(5, 'Garlic', 3)
            tree.selectItem(item)
            expect((tree.selectedItem.value as any)?.parent).toBe(3)

            await tree.moveItem(item, 10)

            expect(tree.selectedItem.value?.id).toBe(5)
            expect((tree.selectedItem.value as any)?.parent).toBe(10)
        })

        it('reports success so callers can sync their own copy of the moved item', async () => {
            mockMove.mockResolvedValue({})
            mockList.mockResolvedValue({results: [], next: null})

            const tree = createTree()

            expect(await tree.moveItem(makeItem(5, 'Garlic', 3), 10)).toBe(true)
        })

        it('reports failure when the move request is rejected', async () => {
            mockMove.mockRejectedValue(new Error('cannot move under a descendant'))

            const tree = createTree()

            expect(await tree.moveItem(makeItem(5, 'Garlic', 3), 10)).toBe(false)
        })

        it('does not touch selectedItem when a DIFFERENT item is moved', async () => {
            mockMove.mockResolvedValue({})
            mockList.mockResolvedValue({results: [], next: null})

            const tree = createTree()
            const selected = makeItem(1, 'Selected', 2)
            tree.selectItem(selected)

            await tree.moveItem(makeItem(5, 'Other', 3), 10)

            expect((tree.selectedItem.value as any)?.parent).toBe(2)
        })
    })

    describe('removeParent', () => {
        it('calls move with parentId=0', async () => {
            mockMove.mockResolvedValue({})
            mockList.mockResolvedValue({results: [], next: null})

            const tree = createTree()
            const item = makeItem(5, 'Garlic', 3)
            await tree.removeParent(item)

            expect(mockMove).toHaveBeenCalledWith(item, 0)
        })
    })

    describe('mergeItem', () => {
        it('calls model.merge with source and target', async () => {
            mockMerge.mockResolvedValue({})
            mockList.mockResolvedValue({results: [], next: null})

            const tree = createTree()
            const source = makeItem(5, 'Garlic', 3)
            const target = makeItem(10, 'Garlic Powder', 3)
            // both lists are held already, so listing them again shows they were dropped
            await tree.loadChildren(3)
            await tree.loadChildren(10)
            mockList.mockClear()
            await tree.mergeItem(source, target)

            expect(mockMerge).toHaveBeenCalledWith(source, target)
            // the source's parent and the target are listed again, the source itself is not
            expect(mockList.mock.calls.map(c => c[0].root)).toEqual([3, 10])
            expect(tree.operating.value).toBe(false)
        })

        it('clears selection if merged item was selected', async () => {
            mockMerge.mockResolvedValue({})
            mockList.mockResolvedValue({results: [], next: null})

            const tree = createTree()
            const source = makeItem(5, 'Garlic', 3)
            tree.selectItem(source)
            expect(tree.selectedItem.value?.id).toBe(5)

            await tree.mergeItem(source, makeItem(10, 'Target', 3))
            expect(tree.selectedItem.value).toBeNull()
        })

        it('invalidates the source\'s own cache entry and the target\'s cache entry, and reloads the target', async () => {
            const source = makeItem(5, 'Garlic', 3)
            const target = makeItem(10, 'Garlic Powder', 3)
            mockMerge.mockResolvedValue({})
            mockList.mockImplementation(async (params: any) => {
                if (params.root === 5) return {results: [makeItem(50, 'FormerChildOfSource', 5)], next: null}
                if (params.root === 10) return {results: [makeItem(50, 'FormerChildOfSource', 10)], next: null}
                return {results: [], next: null}
            })

            const tree = createTree()
            // Pre-populate: source is expanded with a child, target already loaded (empty).
            await tree.loadChildren(5)
            await tree.loadChildren(10)
            expect((tree.findItemInCache(50) as any)?.parent).toBe(5)

            await tree.mergeItem(source, target)

            // Target's subtree must be reloaded so the newly-merged former child of source
            // shows up under target immediately, not just after a manual collapse/re-expand.
            expect((tree.findItemInCache(50) as any)?.parent).toBe(10)
        })
    })

    describe('expandToItem', () => {
        it('expands ancestors and selects or skips based on selectAfter flag', async () => {
            const editingItem = makeItem(1, 'Root', null)
            mockList
                .mockResolvedValueOnce({results: [makeItem(1, 'Root', null, 2)], next: null})
                .mockResolvedValueOnce({results: [makeItem(10, 'Target', 1, 0), makeItem(11, 'Other', 1)], next: null})
                .mockResolvedValueOnce({results: [], next: null})
            mockRetrieve.mockResolvedValueOnce(makeItem(10, 'Target', 1))

            const tree = createTree(editingItem)
            await tree.expandToItem(10, true)
            expect(tree.expandedIds.value.has(1)).toBe(true)
            expect(tree.selectedItem.value?.id).toBe(10)

            // Without selection
            mockList
                .mockResolvedValueOnce({results: [makeItem(1, 'Root', null, 1)], next: null})
                .mockResolvedValueOnce({results: [makeItem(10, 'Child', 1)], next: null})
                .mockResolvedValueOnce({results: [], next: null})
            mockRetrieve.mockResolvedValueOnce(makeItem(10, 'Child', 1))

            const tree2 = createTree()
            await tree2.expandToItem(10, false)
            expect(tree2.expandedIds.value.has(1)).toBe(true)
            expect(tree2.selectedItem.value).toBeNull()
        })
    })

    describe('expandFocusPath', () => {
        it('expands ancestors to the editing item without selecting it', async () => {
            // Editing item: id=10, parent=1
            // Item 1 (root): parent=null
            const editingItem = makeItem(10, 'Produce', 1, 3)

            mockList
                .mockResolvedValueOnce({results: [makeItem(1, 'Root', null, 2)], next: null}) // root load
                .mockResolvedValueOnce({results: [makeItem(10, 'Produce', 1, 3), makeItem(11, 'Dairy', 1)], next: null}) // children of 1
                .mockResolvedValueOnce({results: [makeItem(100, 'Veggies', 10)], next: null}) // children of 10

            mockRetrieve.mockResolvedValueOnce(editingItem) // fetch editing item to get parent

            const tree = createTree(editingItem)
            await tree.expandFocusPath()

            expect(tree.expandedIds.value.has(1)).toBe(true)
            expect(tree.expandedIds.value.has(10)).toBe(true)
            // Should NOT select — selecting would open the panel
            expect(tree.selectedItem.value).toBeNull()
        })
    })

    describe('breadcrumbs', () => {
        it('returns path from root to selected item', async () => {
            mockList
                .mockResolvedValueOnce({results: [makeItem(1, 'Root', null, 1)], next: null})
                .mockResolvedValueOnce({results: [makeItem(10, 'Child', 1)], next: null})

            const tree = createTree()
            await tree.loadChildren(null)
            await tree.toggleExpand(1)

            tree.selectItem(makeItem(10, 'Child', 1))
            await nextTick()

            expect(tree.breadcrumbs.value).toEqual([
                {id: 1, name: 'Root'},
                {id: 10, name: 'Child'},
            ])
        })
    })

    describe('drill-down', () => {
        it('drillInto sets drillParentId and loads children', async () => {
            const children = [makeItem(10, 'Child', 5)]
            mockList
                .mockResolvedValueOnce({results: [makeItem(5, 'Parent', null, 1)], next: null})
                .mockResolvedValueOnce({results: children, next: null})

            const tree = createTree()
            await tree.loadChildren(null)
            await tree.drillInto(5)

            expect(tree.drillParentId.value).toBe(5)
            expect(tree.drillItems.value).toHaveLength(1)
            expect(tree.drillItems.value[0].name).toBe('Child')
        })

        it('drillBack navigates to parent of current parent', async () => {
            mockList
                .mockResolvedValueOnce({results: [makeItem(1, 'Root', null, 1)], next: null})
                .mockResolvedValueOnce({results: [makeItem(5, 'Mid', 1, 1)], next: null})
                .mockResolvedValueOnce({results: [makeItem(10, 'Leaf', 5)], next: null})

            const tree = createTree()
            await tree.loadChildren(null)
            await tree.drillInto(1)
            await tree.drillInto(5)
            expect(tree.drillParentId.value).toBe(5)

            await tree.drillBack()
            expect(tree.drillParentId.value).toBe(1)
        })

        it('drillBack from depth-1 and drillTo(null) both return to root', async () => {
            mockList
                .mockResolvedValueOnce({results: [makeItem(1, 'Root', null, 1)], next: null})
                .mockResolvedValueOnce({results: [makeItem(5, 'Child', 1)], next: null})

            const tree = createTree()
            await tree.loadChildren(null)
            await tree.drillInto(1)
            expect(tree.drillParentId.value).toBe(1)

            await tree.drillBack()
            expect(tree.drillParentId.value).toBeNull()

            // drillTo(null) achieves the same result
            await tree.drillInto(1)
            await tree.drillTo(null)
            expect(tree.drillParentId.value).toBeNull()
        })

        it('drillItems returns FlatTreeNode[] with depth=0', async () => {
            mockList.mockResolvedValue({results: [makeItem(10, 'A', 5, 2), makeItem(11, 'B', 5)], next: null})

            const tree = createTree()
            await tree.drillInto(5)

            expect(tree.drillItems.value[0].depth).toBe(0)
            expect(tree.drillItems.value[0].hasChildren).toBe(true)
            expect(tree.drillItems.value[1].hasChildren).toBe(false)
        })

        it('drillBreadcrumbs returns path from root to drill parent', async () => {
            mockList
                .mockResolvedValueOnce({results: [makeItem(1, 'Root', null, 1)], next: null}) // root
                .mockResolvedValueOnce({results: [makeItem(5, 'Mid', 1, 1)], next: null}) // children of 1
                .mockResolvedValueOnce({results: [makeItem(10, 'Leaf', 5)], next: null}) // children of 5

            const tree = createTree()
            await tree.loadChildren(null)
            await tree.drillInto(1)
            await tree.drillInto(5)

            // drillParentId is 5, breadcrumbs should show path to 5
            expect(tree.drillBreadcrumbs.value).toEqual([
                {id: 1, name: 'Root'},
                {id: 5, name: 'Mid'},
            ])
        })

        it('drillTo a not-yet-browsed node (search-result jump) resolves drillParent and breadcrumbs', async () => {
            // No prior loadChildren/drillInto walk for this branch at all — simulates clicking
            // a search result for an item whose parent has never been browsed to. Keyed by the
            // actual `root` param requested (not call order) so the test genuinely distinguishes
            // "only loadChildren(5) ran" (the bug) from "loadChildren(1) also ran" (the fix).
            mockRetrieve.mockResolvedValueOnce(makeItem(5, 'Mid', 1))
            mockList.mockImplementation(async (params: any) => {
                if (params.root === 1) return {results: [makeItem(5, 'Mid', 1)], next: null} // children of 1 — makes id=5 findable
                if (params.root === 5) return {results: [makeItem(10, 'Leaf', 5)], next: null} // children of 5 — the drill view itself
                return {results: [], next: null}
            })

            const tree = createTree()
            await tree.drillTo(5)

            expect(mockList).toHaveBeenCalledWith(expect.objectContaining({root: 1}))
            expect(tree.drillParent.value).not.toBeNull()
            expect((tree.drillParent.value as any)?.name).toBe('Mid')
            expect(tree.drillBreadcrumbs.value.length).toBeGreaterThan(0)
        })

        it('drillHasMore reflects cache hasMore flag', async () => {
            mockList.mockResolvedValue({results: [makeItem(1, 'A', null)], next: 'page2'})

            const tree = createTree()
            await tree.drillTo(null)

            expect(tree.drillHasMore.value).toBe(true)
        })

        it('drillLoadMore fetches next page', async () => {
            mockList
                .mockResolvedValueOnce({results: [makeItem(1, 'A', null)], next: 'page2'})
                .mockResolvedValueOnce({results: [makeItem(2, 'B', null)], next: null})

            const tree = createTree()
            await tree.drillTo(null)
            expect(tree.drillItems.value).toHaveLength(1)

            await tree.drillLoadMore()
            expect(tree.drillItems.value).toHaveLength(2)
        })

        it('initDrill sets drillParentId to editing item parent', async () => {
            const editingItem = makeItem(10, 'Produce', 1, 3)
            mockList
                .mockResolvedValueOnce({results: [makeItem(1, 'Root', null, 2)], next: null})
                .mockResolvedValueOnce({results: [makeItem(10, 'Produce', 1, 3), makeItem(11, 'Other', 1)], next: null})

            mockRetrieve.mockResolvedValueOnce(editingItem)

            const tree = createTree(editingItem)
            await tree.initDrill()

            // Should be at the editing item's parent level
            expect(tree.drillParentId.value).toBe(1)
            expect(tree.drillItems.value.some(i => i.id === 10)).toBe(true)
        })
    })

    describe('loadMoreChildren', () => {
        it('appends to cached items and advances page', async () => {
            const page1 = [makeItem(1, 'A', null), makeItem(2, 'B', null)]
            const page2 = [makeItem(3, 'C', null), makeItem(4, 'D', null)]
            mockList
                .mockResolvedValueOnce({results: page1, next: 'page2'})
                .mockResolvedValueOnce({results: page2, next: null})

            const tree = createTree()
            await tree.loadChildren(null)
            // 2 items + 1 load-more sentinel
            const realItems = tree.flatTree.value.filter((n: any) => !n.isLoadMore)
            expect(realItems).toHaveLength(2)

            await tree.loadMoreChildren(null)
            const afterLoad = tree.flatTree.value.filter((n: any) => !n.isLoadMore)
            expect(afterLoad).toHaveLength(4)
            expect(afterLoad[2].name).toBe('C')
        })

        it('is a noop when hasMore is false', async () => {
            mockList.mockResolvedValueOnce({results: [makeItem(1, 'A', null)], next: null})

            const tree = createTree()
            await tree.loadChildren(null)
            await tree.loadMoreChildren(null)

            expect(mockList).toHaveBeenCalledTimes(1)
        })
    })

    describe('flatTree load-more sentinel', () => {
        it('appends sentinel when hasMore is true', async () => {
            mockList.mockResolvedValueOnce({results: [makeItem(1, 'A', null, 2)], next: 'page2'})

            const tree = createTree()
            await tree.loadChildren(null)

            const sentinel = tree.flatTree.value.find((n: any) => n.isLoadMore)
            expect(sentinel).toBeTruthy()
            expect(sentinel!.loadMoreParentId).toBeNull()
        })

        it('omits sentinel when hasMore is false', async () => {
            mockList.mockResolvedValueOnce({results: [makeItem(1, 'A', null)], next: null})

            const tree = createTree()
            await tree.loadChildren(null)

            expect(tree.flatTree.value.every((n: any) => !n.isLoadMore)).toBe(true)
        })
    })

    describe('doSearch', () => {
        it('clears results when query is under 2 chars', async () => {
            const tree = createTree()
            await tree.doSearch('a')
            expect(tree.searchResults.value).toEqual([])
            expect(mockList).not.toHaveBeenCalled()
        })

        it('triggers API search after debounce for query >= 2 chars', async () => {
            vi.useFakeTimers()
            const results = [makeItem(5, 'Apple', null)]
            mockList.mockResolvedValueOnce({results, next: null})

            const tree = createTree()
            tree.doSearch('app')
            vi.advanceTimersByTime(300)
            await vi.runAllTimersAsync()

            expect(mockList).toHaveBeenCalledWith(expect.objectContaining({query: 'app', page: 1, pageSize: 20}))
            expect(tree.searchResults.value).toHaveLength(1)
            vi.useRealTimers()
        })

        it('surfaces an error toast (and clears the searching flag) instead of throwing when list() rejects', async () => {
            const {useMessageStore, ErrorMessageType} = await import('@/stores/MessageStore')
            const addErrorSpy = vi.spyOn(useMessageStore(), 'addError')
            vi.useFakeTimers()
            mockList.mockRejectedValueOnce(new Error('boom'))

            const tree = createTree()
            tree.doSearch('app')
            vi.advanceTimersByTime(300)
            await vi.runAllTimersAsync()

            expect(addErrorSpy).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, expect.any(Error))
            expect(tree.searching.value).toBe(false)
            vi.useRealTimers()
        })
    })

    describe('breadcrumbs', () => {
        it('falls back to editingItem when nothing selected', async () => {
            const editing = makeItem(10, 'Produce', 1, 3)
            editing.fullName = 'Root > Produce'
            mockList.mockResolvedValueOnce({results: [editing], next: null})

            const tree = createTree(editing)
            await tree.loadChildren(null)
            // Do not select anything — breadcrumbs should use editingItem
            expect(tree.breadcrumbs.value.length).toBeGreaterThanOrEqual(1)
            // its parent is not loaded, so the path is the item alone
            expect(tree.breadcrumbs.value).toEqual([{id: 10, name: 'Produce'}])
        })
    })

    describe('doSearch with a short query', () => {
        it('drops the earlier results and the search that is still waiting', async () => {
            vi.useFakeTimers()
            mockList.mockResolvedValue({results: [makeItem(5, 'Apple', null)], next: null})
            const tree = createTree()
            tree.doSearch('app')
            await vi.advanceTimersByTimeAsync(300)
            expect(tree.searchResults.value).toHaveLength(1)

            tree.doSearch('appl')
            tree.doSearch('a')

            expect(tree.searchResults.value).toEqual([])
            await vi.advanceTimersByTimeAsync(300)
            expect(mockList).toHaveBeenCalledTimes(1)
            expect(tree.searchResults.value).toEqual([])
        })
    })

    describe('failures', () => {
        async function errorSpy() {
            const {useMessageStore, ErrorMessageType} = await import('@/stores/MessageStore')
            return {spy: vi.spyOn(useMessageStore(), 'addError'), ErrorMessageType}
        }

        it('reports a missing model instead of loading', async () => {
            const {spy, ErrorMessageType} = await errorSpy()
            const tree = useHierarchyTree({model: computed(() => false as const), editingItem: computed(() => ({}) as any)})

            await tree.loadChildren(null)

            expect(spy).toHaveBeenCalledTimes(1)
            expect(spy).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, new Error('GenericModel not available'))
            expect(mockList).not.toHaveBeenCalled()
            expect(tree.isLoading(null)).toBe(false)
        })

        it('keeps the tree and the selection when a move is rejected', async () => {
            const {spy, ErrorMessageType} = await errorSpy()
            const error = new Error('no')
            mockList.mockResolvedValue({results: [makeItem(5, 'Garlic', 3)], next: null})
            mockMove.mockRejectedValue(error)
            const tree = createTree()
            await tree.loadChildren(3)
            const item = makeItem(5, 'Garlic', 3)
            tree.selectItem(item)

            await tree.moveItem(item, 10)

            expect(spy).toHaveBeenCalledTimes(1)
            expect(spy).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, error)
            expect((tree.selectedItem.value as any).parent).toBe(3)
            expect(tree.findItemInCache(5)).not.toBeNull()
            expect(mockList).toHaveBeenCalledTimes(1)
            expect(tree.operating.value).toBe(false)
        })

        it('keeps the selection when a merge is rejected', async () => {
            const {spy, ErrorMessageType} = await errorSpy()
            const error = new Error('no')
            mockMerge.mockRejectedValue(error)
            const tree = createTree()
            const source = makeItem(5, 'Garlic', 3)
            tree.selectItem(source)

            await tree.mergeItem(source, makeItem(10, 'Target', 3))

            expect(spy).toHaveBeenCalledTimes(1)
            expect(spy).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, error)
            expect(tree.selectedItem.value?.id).toBe(5)
            expect(mockList).not.toHaveBeenCalled()
            expect(tree.operating.value).toBe(false)
        })
    })

    describe('moveItem to the root', () => {
        it('lists the old parent and the root again, and the selected item has no parent', async () => {
            mockMove.mockResolvedValue({})
            mockList.mockResolvedValue({results: [], next: null})
            const tree = createTree()
            await tree.loadChildren(null)
            mockList.mockClear()
            const item = makeItem(5, 'Garlic', 3)
            tree.selectItem(item)

            expect(await tree.moveItem(item, 0)).toBe(true)

            expect(mockMove).toHaveBeenCalledWith(item, 0)
            expect(mockList.mock.calls.map(c => c[0].root)).toEqual([3, 0])
            expect((tree.selectedItem.value as any).parent).toBeNull()
        })
    })
})

describe('useHierarchyTree loads asked for twice at once', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        mockList.mockReset()
    })

    const tree = () => useHierarchyTree({model: computed(() => mockGenericModel as any), editingItem: computed(() => ({}) as any)})

    it('asks for the children once', async () => {
        mockList.mockResolvedValue({results: [makeItem(1, 'a', null)], next: null})
        const t = tree()

        await Promise.all([t.loadChildren(null), t.loadChildren(null)])

        expect(mockList).toHaveBeenCalledTimes(1)
    })

    it('adds the next page once', async () => {
        mockList.mockResolvedValueOnce({results: [makeItem(1, 'a', null)], next: 'more'})
            .mockResolvedValue({results: [makeItem(2, 'b', null)], next: null})
        const t = tree()
        await t.loadChildren(null)

        await Promise.all([t.loadMoreChildren(null), t.loadMoreChildren(null)])

        expect(mockList).toHaveBeenCalledTimes(2)
        expect(t.flatTree.value.map(n => n.id)).toEqual([1, 2])
    })
})

describe('useHierarchyTree reload while an older load is on its way', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        mockList.mockReset()
    })

    // a move or merge drops the cache; the load from before it must neither be reused nor written
    it('asks again and keeps the newer answer', async () => {
        let finishOld: () => void = () => {}
        mockList.mockImplementationOnce(() => new Promise(resolve => finishOld = () => resolve({results: [makeItem(1, 'old', null)], next: null})))
            .mockResolvedValue({results: [makeItem(2, 'new', null)], next: null})
        const t = useHierarchyTree({model: computed(() => mockGenericModel as any), editingItem: computed(() => ({}) as any)})
        const old = t.loadChildren(null)

        t.invalidateParent(null)
        await t.loadChildren(null)
        finishOld()
        await old

        expect(t.flatTree.value.map(n => n.id)).toEqual([2])
    })
})

describe('useHierarchyTree walking up to the root', () => {
    // nothing below the roots is loaded: each step up has to be fetched
    const root = makeItem(1, 'Root', null, 1)
    const mid = makeItem(2, 'Mid', 1, 1)
    const leaf = {id: 3, parent: 2} as any
    const children: Record<number, any[]> = {0: [root], 1: [mid], 2: [leaf], 3: []}

    beforeEach(() => {
        setActivePinia(createPinia())
        mockList.mockReset().mockImplementation(async ({root}: any) => ({results: children[root], next: null}))
        mockRetrieve.mockReset().mockImplementation(async (id: number) => [root, mid, leaf].find(i => i.id === id))
    })

    const createTree = () => useHierarchyTree({model: computed(() => mockGenericModel as any), editingItem: computed(() => leaf)})
    const listed = () => mockList.mock.calls.map(c => c[0].root).sort()

    it('opens the drill-down at the parent of the item being edited, with every level above loaded', async () => {
        const tree = createTree()

        await tree.initDrill()

        expect(listed()).toEqual([0, 1, 2])
        expect(tree.drillParentId.value).toBe(2)
        // an item without a name is shown by its number
        expect(tree.drillItems.value).toEqual([{id: 3, name: '#3', parent: 2, numchild: 0, depth: 0, hasChildren: false, data: leaf}])
        expect(tree.drillBreadcrumbs.value).toEqual([{id: 1, name: 'Root'}, {id: 2, name: 'Mid'}])
    })

    it('expands every level down to the item and its own', async () => {
        const tree = createTree()

        await tree.expandToItem(3)

        expect(listed()).toEqual([0, 1, 2, 3])
        expect([...tree.expandedIds.value].sort()).toEqual([1, 2, 3])
        expect(tree.flatTree.value.map(n => [n.id, n.name, n.depth, n.hasChildren])).toEqual([[1, 'Root', 0, true], [2, 'Mid', 1, true], [3, '#3', 2, false]])
    })

    it.each(['initDrill', 'expandToItem'] as const)('%s goes as far up as it can when an ancestor cannot be read', async (method) => {
        mockRetrieve.mockImplementation(async (id: number) => {
            if (id === 2) throw new Error('gone')
            return leaf
        })
        const tree = createTree()

        await expect(method === 'initDrill' ? tree.initDrill() : tree.expandToItem(3)).resolves.toBeUndefined()

        expect(listed()).toContain(2)
        expect(listed()).not.toContain(1)
    })

    it('adds the next page under a parent after what is there, keeping the page size', async () => {
        mockList.mockReset()
            .mockResolvedValueOnce({results: [mid], next: 'more'})
            .mockResolvedValueOnce({results: [leaf], next: null})
        const tree = createTree()

        await tree.loadChildren(1)
        await tree.loadMoreChildren(1)
        await tree.drillInto(1)

        expect(mockList.mock.calls.map(c => c[0])).toEqual([{root: 1, page: 1, pageSize: 25}, {root: 1, page: 2, pageSize: 25}])
        expect(tree.drillItems.value.map(i => i.id)).toEqual([2, 3])
        expect(tree.drillHasMore.value).toBe(false)
    })
})

describe('useHierarchyTree search that is left or overtaken', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        mockList.mockReset()
        vi.useFakeTimers()
    })
    afterEach(() => vi.useRealTimers())

    const tree = () => useHierarchyTree({model: computed(() => mockGenericModel as any), editingItem: computed(() => makeItem(10, 'Produce', null, 3))})

    it('stops showing a search once the query is too short for one', async () => {
        const t = tree()
        t.doSearch('app')
        t.doSearch('a')
        await vi.runAllTimersAsync()

        expect(t.searching.value).toBe(false)
        expect(mockList).not.toHaveBeenCalled()
    })

    it('ignores the answer of a search that a newer query replaced', async () => {
        let first!: (r: any) => void
        mockList.mockReturnValueOnce(new Promise(resolve => first = resolve)).mockResolvedValue({results: [makeItem(2, 'Banana', null)]})
        const t = tree()

        t.doSearch('app')
        await vi.advanceTimersByTimeAsync(300)
        t.doSearch('ban')
        await vi.advanceTimersByTimeAsync(300)
        first({results: [makeItem(1, 'Apple', null)]})
        await vi.runAllTimersAsync()

        expect(t.searchResults.value.map(r => r.id)).toEqual([2])
        expect(t.searching.value).toBe(false)
    })

    it('says so when a search is answered with not found, and does not keep the results of the query before', async () => {
        const {useMessageStore} = await import('@/stores/MessageStore')
        const addError = vi.spyOn(useMessageStore(), 'addError')
        mockList.mockResolvedValueOnce({results: [makeItem(1, 'Apple', null)]}).mockRejectedValue(Object.assign(new Error('gone'), {response: {status: 404}}))
        const t = tree()

        t.doSearch('app')
        await vi.runAllTimersAsync()
        t.doSearch('ban')
        await vi.runAllTimersAsync()

        expect(addError).toHaveBeenCalledTimes(1)
        expect(t.searchResults.value).toEqual([])
    })
})
