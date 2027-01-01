import {computed, type ComputedRef, type Ref, ref, shallowReactive, shallowRef, watch} from "vue"
import type {EditorSupportedTypes, GenericModel} from "@/types/Models"
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore"
import {useApiRequest} from "@/composables/useApiRequest"
import type {FlatTreeNode, BreadcrumbItem, HierarchyCacheEntry} from "./types"

const PAGE_SIZE = 25

/** what the tree reads of an item: every model that has a hierarchy carries these */
type TreeItem = EditorSupportedTypes & {name?: string, parent?: number | null, numchild?: number}

const treeFields = (item: EditorSupportedTypes) => item as TreeItem

const itemName = (item: EditorSupportedTypes) => treeFields(item).name ?? `#${item.id}`

const parentOf = (item: EditorSupportedTypes) => treeFields(item).parent ?? null

function toFlatNode(item: EditorSupportedTypes, depth: number): FlatTreeNode {
    const numchild = treeFields(item).numchild ?? 0
    return {id: item.id!, name: itemName(item), parent: parentOf(item), numchild, depth, hasChildren: numchild > 0, data: item}
}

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
        await fetchPage(parentId)
    }

    async function fetchMoreChildren(parentId: number | null): Promise<void> {
        const entry = childrenCache.get(parentId)
        if (!entry || !entry.hasMore) return
        await fetchPage(parentId, entry)
    }

    /** reads the first page of a parent's children, or the one after `loaded`, and caches all there are */
    async function fetchPage(parentId: number | null, loaded?: HierarchyCacheEntry): Promise<void> {
        const version = versionOf(parentId)

        const key = parentId ?? 'root'
        addToLoadingIds(key)

        try {
            const page = (loaded?.page ?? 0) + 1
            const response = await getModel().list({root: parentId ?? 0, page, pageSize: PAGE_SIZE})
            if (version !== versionOf(parentId)) return
            childrenCache.set(parentId, {
                items: [...(loaded?.items ?? []), ...(response.results ?? [])],
                hasMore: !!response.next,
                page,
            })
        } catch (err) {
            messageStore.addError(ErrorMessageType.FETCH_ERROR, err)
            // a node whose children could not be read is not open: one more press reads them again
            if (!loaded && parentId !== null) removeFromExpandedIds(parentId)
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
                result.push(toFlatNode(child, depth))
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
                    data: {} as EditorSupportedTypes,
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
            path.unshift({id: item.id!, name: itemName(item)})
            currentId = parentOf(item)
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

    /**
     * The ids above an item, the root's first. An ancestor that is not loaded is retrieved; the walk ends at one that cannot be.
     */
    async function ancestorIdsOf(itemId: number): Promise<number[]> {
        const gm = getModel()
        const ancestorIds: number[] = []
        let currentId: number | null = itemId

        while (currentId !== null) {
            let item = findItemInCache(currentId)
            if (!item) {
                try {
                    item = await gm.retrieve(currentId) as EditorSupportedTypes
                } catch {
                    break
                }
            }
            currentId = parentOf(item)
            if (currentId !== null) {
                ancestorIds.unshift(currentId)
            }
        }

        return ancestorIds
    }

    async function expandToItem(targetId: number, selectAfter = false): Promise<void> {
        getModel()  // a missing model throws before anything is loaded

        // Load root nodes first
        await loadChildren(null)

        // Expand each ancestor and load its children
        for (const id of await ancestorIdsOf(targetId)) {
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

    // a failed search leaves no results: those of the query before are no matches for this one. Nothing draws the failure, so a 404 is reported too
    const searchRead = useApiRequest(async (_signal, query: string) => await getModel().list({query, page: 1, pageSize: 20}),
        {keep: 'clear', report404: true})
    watch(() => searchRead.data, response => {
        searchResults.value = response?.results ?? []
    }, {flush: 'sync'})
    watch(() => searchRead.state, state => {
        if (state !== 'loading') searching.value = false
    }, {flush: 'sync'})

    async function doSearch(query: string): Promise<void> {
        if (searchTimeout) clearTimeout(searchTimeout)
        // the answer of the query before no longer counts
        searchRead.abort()

        if (!query || query.length < 2) {
            searchResults.value = []
            searching.value = false
            return
        }

        searching.value = true
        searchTimeout = setTimeout(() => searchRead.run(query), 300)
    }

    // --- Hierarchy Operations ---

    async function moveItem(item: EditorSupportedTypes, parentId: number): Promise<boolean> {
        operating.value = true
        try {
            const gm = getModel()
            await gm.move(item, parentId)
            messageStore.addPreparedMessage(PreparedMessage.MOVE_SUCCESS)

            // Invalidate caches for source and destination parents
            const sourceParentId = parentOf(item)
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
        } catch (err) {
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
            const sourceParentId = parentOf(source)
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
        } catch (err) {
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
        return entry.items.map(child => toFlatNode(child, 0))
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
        const grandparentId = parent ? parentOf(parent) : null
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
            const item = await gm.retrieve(itemId) as EditorSupportedTypes
            await loadChildren(parentOf(item))
        } catch (err) {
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
        getModel()  // a missing model throws before anything is loaded
        const targetId = editingItem.value.id!

        // Load root nodes
        await loadChildren(null)

        // Load every level above the item, the nearest first
        for (const id of (await ancestorIdsOf(targetId)).reverse()) {
            await loadChildren(id)
        }

        // Set drill to the editing item's parent level so the item is visible
        const editItem = findItemInCache(targetId)
        drillParentId.value = editItem ? parentOf(editItem) : null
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
