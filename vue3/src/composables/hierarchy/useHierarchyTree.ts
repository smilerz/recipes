import {computed, type ComputedRef, type Ref, ref, shallowReactive, shallowRef, watch} from "vue"
import type {EditorSupportedTypes, GenericModel} from "@/types/Models"
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore"
import type {FlatTreeNode, BreadcrumbItem, HierarchyCacheEntry} from "./types"

export interface UseHierarchyTreeOptions {
    model: ComputedRef<GenericModel | false>
    editingItem: ComputedRef<EditorSupportedTypes>
}

export function useHierarchyTree(options: UseHierarchyTreeOptions) {
    const {model, editingItem} = options
    const messageStore = useMessageStore()

    // --- State ---
    const childrenCache = shallowReactive(new Map<number | null, HierarchyCacheEntry>())
    const expandedIds = shallowRef<Set<number>>(new Set())
    const loadingIds = shallowRef<Set<number | string>>(new Set())
    const selectedItem = shallowRef<EditorSupportedTypes | null>(null)
    const searchQuery = ref('')
    const searchResults = shallowRef<EditorSupportedTypes[]>([])
    const searching = ref(false)
    const operating = ref(false)

    // --- Helpers ---

    function getModel(): GenericModel {
        const m = model.value
        if (!m) throw new Error('GenericModel not available')
        return m
    }

    function addToLoadingIds(key: number | string) {
        const next = new Set(loadingIds.value)
        next.add(key)
        loadingIds.value = next
    }

    function removeFromLoadingIds(key: number | string) {
        const next = new Set(loadingIds.value)
        next.delete(key)
        loadingIds.value = next
    }

    function addToExpandedIds(id: number) {
        const next = new Set(expandedIds.value)
        next.add(id)
        expandedIds.value = next
    }

    function removeFromExpandedIds(id: number) {
        const next = new Set(expandedIds.value)
        next.delete(id)
        expandedIds.value = next
    }

    // --- Data Loading ---

    const PAGE_SIZE = 25

    // loads on their way, by parent: asking again waits for the same one instead of loading (and appending) twice
    const pendingLoads = new Map<number | null, Promise<void>>()

    // bumped when a parent's cache is dropped, so a load from before that does not write what it got
    const versions = new Map<number | null, number>()
    const versionOf = (parentId: number | null) => versions.get(parentId) ?? 0

    function once(parentId: number | null, load: () => Promise<void>): Promise<void> {
        let pending = pendingLoads.get(parentId)
        if (!pending) {
            const started: Promise<void> = load().finally(() => {
                if (pendingLoads.get(parentId) === started) pendingLoads.delete(parentId)
            })
            pendingLoads.set(parentId, started)
            pending = started
        }
        return pending
    }

    function loadChildren(parentId: number | null): Promise<void> {
        return once(parentId, () => fetchChildren(parentId))
    }

    function loadMoreChildren(parentId: number | null): Promise<void> {
        return once(parentId, () => fetchMoreChildren(parentId))
    }

    async function fetchChildren(parentId: number | null): Promise<void> {
        if (childrenCache.has(parentId)) return
        const version = versionOf(parentId)

        const key = parentId ?? 'root'
        addToLoadingIds(key)

        try {
            const gm = getModel()
            const rootParam = parentId === null ? 0 : parentId
            const response = await gm.list({root: rootParam, page: 1, pageSize: PAGE_SIZE} as any)
            if (version !== versionOf(parentId)) return
            childrenCache.set(parentId, {
                items: response.results ?? [],
                hasMore: !!response.next,
                page: 1,
            })
        } catch (err: any) {
            messageStore.addError(ErrorMessageType.FETCH_ERROR, err)
        } finally {
            removeFromLoadingIds(key)
        }
    }

    async function fetchMoreChildren(parentId: number | null): Promise<void> {
        const entry = childrenCache.get(parentId)
        if (!entry || !entry.hasMore) return
        const version = versionOf(parentId)

        const key = parentId ?? 'root'
        addToLoadingIds(key)

        try {
            const gm = getModel()
            const rootParam = parentId === null ? 0 : parentId
            const nextPage = entry.page + 1
            const response = await gm.list({root: rootParam, page: nextPage, pageSize: PAGE_SIZE} as any)
            if (version !== versionOf(parentId)) return
            childrenCache.set(parentId, {
                items: [...entry.items, ...(response.results ?? [])],
                hasMore: !!response.next,
                page: nextPage,
            })
        } catch (err: any) {
            messageStore.addError(ErrorMessageType.FETCH_ERROR, err)
        } finally {
            removeFromLoadingIds(key)
        }
    }

    async function toggleExpand(nodeId: number): Promise<void> {
        if (expandedIds.value.has(nodeId)) {
            removeFromExpandedIds(nodeId)
        } else {
            addToExpandedIds(nodeId)
            await loadChildren(nodeId)
        }
    }

    function isLoading(nodeId: number | null): boolean {
        return loadingIds.value.has(nodeId ?? 'root')
    }

    // --- Flat Tree ---

    const flatTree = computed<FlatTreeNode[]>(() => {
        const result: FlatTreeNode[] = []

        function walk(parentId: number | null, depth: number) {
            const entry = childrenCache.get(parentId)
            if (!entry) return
            for (const child of entry.items) {
                const id = child.id!
                const hasChildren = (child as any).numchild > 0
                result.push({
                    id,
                    name: (child as any).name ?? `#${id}`,
                    parent: (child as any).parent ?? null,
                    numchild: (child as any).numchild ?? 0,
                    depth,
                    hasChildren,
                    data: child,
                })
                if (expandedIds.value.has(id) && childrenCache.has(id)) {
                    walk(id, depth + 1)
                }
            }
            // Add "Load more" sentinel if there are more pages
            if (entry.hasMore) {
                result.push({
                    id: -(parentId ?? 0) - 99999, // unique negative id for sentinel
                    name: '',
                    parent: parentId,
                    numchild: 0,
                    depth,
                    hasChildren: false,
                    data: {} as any,
                    isLoadMore: true,
                    loadMoreParentId: parentId,
                })
            }
        }

        walk(null, 0)
        return result
    })

    // --- Breadcrumbs ---

    const breadcrumbs = computed<BreadcrumbItem[]>(() => {
        const targetId = selectedItem.value?.id ?? editingItem.value.id
        if (!targetId) return []
        return buildBreadcrumbPath(targetId)
    })

    function buildBreadcrumbPath(itemId: number): BreadcrumbItem[] {
        const path: BreadcrumbItem[] = []
        let currentId: number | null = itemId

        while (currentId !== null) {
            const item = findItemInCache(currentId)
            if (!item) break
            path.unshift({id: item.id!, name: (item as any).name ?? `#${item.id}`})
            currentId = (item as any).parent ?? null
        }

        return path
    }

    function findItemInCache(itemId: number): EditorSupportedTypes | null {
        for (const [, entry] of childrenCache) {
            const found = entry.items.find(i => i.id === itemId)
            if (found) return found
        }
        return null
    }

    // --- Focus Path ---

    async function expandToItem(targetId: number, selectAfter = false): Promise<void> {
        const gm = getModel()

        // Load root nodes first
        await loadChildren(null)

        // Walk up the ancestor chain by fetching each ancestor
        const ancestorIds: number[] = []
        let currentId: number | null = targetId

        while (currentId !== null) {
            const item = findItemInCache(currentId)
            if (item) {
                const parentId = (item as any).parent ?? null
                if (parentId !== null) {
                    ancestorIds.unshift(parentId)
                }
                currentId = parentId
            } else {
                try {
                    const fetched = await gm.retrieve(currentId)
                    const parentId = (fetched as any).parent ?? null
                    if (parentId !== null) {
                        ancestorIds.unshift(parentId)
                    }
                    currentId = parentId
                } catch {
                    break
                }
            }
        }

        // Expand each ancestor and load its children
        for (const id of ancestorIds) {
            addToExpandedIds(id)
            await loadChildren(id)
        }

        // Also expand the target to show its children
        addToExpandedIds(targetId)
        await loadChildren(targetId)

        // Optionally select the item (opens the panel)
        if (selectAfter) {
            const item = findItemInCache(targetId)
            if (item) {
                selectedItem.value = item
            }
        }
    }

    async function expandFocusPath(): Promise<void> {
        await expandToItem(editingItem.value.id!, false)
    }

    // --- Selection ---

    function selectItem(item: EditorSupportedTypes): void {
        if (selectedItem.value && selectedItem.value.id === item.id) {
            selectedItem.value = null
        } else {
            selectedItem.value = item
        }
    }

    function clearSelection(): void {
        selectedItem.value = null
    }

    // --- Search ---

    let searchTimeout: ReturnType<typeof setTimeout> | null = null

    async function doSearch(query: string): Promise<void> {
        searchQuery.value = query
        if (searchTimeout) clearTimeout(searchTimeout)

        if (!query || query.length < 2) {
            searchResults.value = []
            return
        }

        searching.value = true
        searchTimeout = setTimeout(async () => {
            try {
                const gm = getModel()
                const response = await gm.list({query, page: 1, pageSize: 20} as any)
                searchResults.value = response.results ?? []
            } catch (err: any) {
                messageStore.addError(ErrorMessageType.FETCH_ERROR, err)
            } finally {
                searching.value = false
            }
        }, 300)
    }

    // --- Hierarchy Operations ---

    async function moveItem(item: EditorSupportedTypes, parentId: number): Promise<boolean> {
        operating.value = true
        try {
            const gm = getModel()
            await gm.move(item, parentId)
            messageStore.addPreparedMessage(PreparedMessage.MOVE_SUCCESS)

            // Invalidate caches for source and destination parents
            const sourceParentId = (item as any).parent ?? null
            invalidateParent(sourceParentId)
            if (parentId === 0) {
                invalidateParent(null) // root
            } else {
                invalidateParent(parentId)
            }

            // Reload affected caches
            await loadChildren(sourceParentId)
            if (parentId === 0) {
                await loadChildren(null)
            } else {
                await loadChildren(parentId)
            }

            // Keep the moved item's own parent field in sync if it's currently selected — the
            // drawer's Parent field reads selectedItem directly, not the cache, so without this
            // it keeps showing the pre-move parent even though the move succeeded.
            if (selectedItem.value?.id === item.id) {
                const newParentId = parentId === 0 ? null : parentId
                selectedItem.value = {...selectedItem.value, parent: newParentId} as EditorSupportedTypes
            }
            return true
        } catch (err: any) {
            messageStore.addError(ErrorMessageType.UPDATE_ERROR, err)
            return false
        } finally {
            operating.value = false
        }
    }

    async function removeParent(item: EditorSupportedTypes): Promise<void> {
        await moveItem(item, 0)
    }

    async function mergeItem(source: EditorSupportedTypes, target: EditorSupportedTypes): Promise<void> {
        operating.value = true
        try {
            const gm = getModel()
            await gm.merge(source, target)
            messageStore.addPreparedMessage(PreparedMessage.MERGE_SUCCESS)

            // Invalidate the source's parent cache since source is now deleted
            const sourceParentId = (source as any).parent ?? null
            invalidateParent(sourceParentId)
            await loadChildren(sourceParentId)

            // The source's own cache entry (if it had children/was expanded) and the merge
            // target's cache entry both need invalidating — a merge re-parents the source's
            // former children onto the target, so target's already-expanded subtree would
            // otherwise keep showing an incomplete hierarchy until a manual collapse/re-expand.
            invalidateParent(source.id!)
            invalidateParent(target.id!)
            await loadChildren(target.id!)

            // Clear selection since the source item no longer exists
            if (selectedItem.value?.id === source.id) {
                selectedItem.value = null
            }
        } catch (err: any) {
            messageStore.addError(ErrorMessageType.UPDATE_ERROR, err)
        } finally {
            operating.value = false
        }
    }

    // --- Mobile Drill-Down ---

    const drillParentId = shallowRef<number | null>(null)

    const drillItems = computed<FlatTreeNode[]>(() => {
        const entry = childrenCache.get(drillParentId.value)
        if (!entry) return []
        return entry.items.map(child => {
            const id = child.id!
            return {
                id,
                name: (child as any).name ?? `#${id}`,
                parent: (child as any).parent ?? null,
                numchild: (child as any).numchild ?? 0,
                depth: 0,
                hasChildren: (child as any).numchild > 0,
                data: child,
            }
        })
    })

    const drillParent = computed<EditorSupportedTypes | null>(() => {
        if (drillParentId.value === null) return null
        return findItemInCache(drillParentId.value)
    })

    const drillBreadcrumbs = computed<BreadcrumbItem[]>(() => {
        if (drillParentId.value === null) return []
        return buildBreadcrumbPath(drillParentId.value)
    })

    const drillHasMore = computed<boolean>(() => {
        const entry = childrenCache.get(drillParentId.value)
        return entry?.hasMore ?? false
    })

    async function drillInto(nodeId: number): Promise<void> {
        drillParentId.value = nodeId
        await loadChildren(nodeId)
    }

    async function drillBack(): Promise<void> {
        const parent = drillParent.value
        const grandparentId = parent ? ((parent as any).parent ?? null) : null
        drillParentId.value = grandparentId
        await loadChildren(grandparentId)
    }

    /**
     * If `itemId` isn't resolvable via findItemInCache (i.e. its parent's children were never
     * loaded), fetch it and load its parent's children so it becomes findable. expandToItem()/
     * initDrill() get this for free by walking the full ancestor chain; a direct jump (e.g.
     * drillTo() from a search result) does not, unless this is called first.
     */
    async function ensureItemResolvable(itemId: number): Promise<void> {
        if (findItemInCache(itemId)) return
        try {
            const gm = getModel()
            const item = await gm.retrieve(itemId)
            const parentId = (item as any).parent ?? null
            await loadChildren(parentId)
        } catch (err: any) {
            messageStore.addError(ErrorMessageType.FETCH_ERROR, err)
        }
    }

    async function drillTo(parentId: number | null): Promise<void> {
        drillParentId.value = parentId
        if (parentId !== null) {
            await ensureItemResolvable(parentId)
        }
        await loadChildren(parentId)
    }

    async function drillLoadMore(): Promise<void> {
        await loadMoreChildren(drillParentId.value)
    }

    async function initDrill(): Promise<void> {
        const gm = getModel()
        const targetId = editingItem.value.id!

        // Load root nodes
        await loadChildren(null)

        // Walk ancestor chain to load all levels
        let currentId: number | null = targetId
        while (currentId !== null) {
            const item = findItemInCache(currentId)
            if (item) {
                currentId = (item as any).parent ?? null
            } else {
                try {
                    const fetched = await gm.retrieve(currentId)
                    currentId = (fetched as any).parent ?? null
                } catch {
                    break
                }
            }
            if (currentId !== null) {
                await loadChildren(currentId)
            }
        }

        // Set drill to the editing item's parent level so the item is visible
        const editItem = findItemInCache(targetId)
        drillParentId.value = editItem ? ((editItem as any).parent ?? null) : null
        await loadChildren(drillParentId.value)
    }

    // --- Cache Management ---

    function invalidateParent(parentId: number | null): void {
        childrenCache.delete(parentId)
        pendingLoads.delete(parentId)
        versions.set(parentId, versionOf(parentId) + 1)
    }

    return {
        // Tree state
        selectedItem: selectedItem as Readonly<typeof selectedItem>,
        expandedIds: expandedIds as Readonly<typeof expandedIds>,
        loadingIds: loadingIds as Readonly<typeof loadingIds>,
        flatTree,
        breadcrumbs,

        // Tree operations
        toggleExpand,
        selectItem,
        clearSelection,
        expandFocusPath,
        expandToItem,
        isLoading,
        loadChildren,
        loadMoreChildren,
        findItemInCache,

        // Search
        searchQuery,
        searchResults: searchResults as Readonly<typeof searchResults>,
        searching: searching as Readonly<Ref<boolean>>,
        doSearch,

        // Hierarchy operations
        moveItem,
        removeParent,
        mergeItem,
        operating: operating as Readonly<Ref<boolean>>,

        // Mobile drill-down
        drillParentId: drillParentId as Readonly<typeof drillParentId>,
        drillItems,
        drillParent,
        drillBreadcrumbs,
        drillHasMore,
        drillInto,
        drillBack,
        drillTo,
        drillLoadMore,
        initDrill,

        // Cache management
        invalidateParent,
    }
}
