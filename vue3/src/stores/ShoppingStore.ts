import {acceptHMRUpdate, defineStore} from "pinia"
import {
    ApiShoppingListEntryListRequest,
    FoodBatchUpdate,
    FoodShopping,
    Recipe,
    ResponseError,
    ShoppingList,
    ShoppingListEntry,
    ShoppingListEntryBulk,
    ShoppingListRecipe,
    Supermarket,
    SupermarketCategory
} from "@/openapi";
import {api} from "@/api/client";
import {computed, ref, shallowRef, triggerRef} from "vue";
import {
    IShoppingList,
    IShoppingListCategory,
    IShoppingListFood,
    IShoppingSyncQueueEntry,
    ShoppingGroupingOptions,
    ShoppingListStats,
    NOT_UNDOABLE_HISTORY_TYPES,
    ShoppingOperationHistoryEntry,
    ShoppingOperationHistoryType
} from "@/types/Shopping";
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import {isDelayed, isEntryVisible} from "@/utils/logic_utils";
import {fetchAllPages} from "@/utils/paging_utils";
import {useLatestRequest} from "@/composables/useLatestRequest";
import {DateTime} from "luxon";

const _STORE_ID = "shopping_store"
const UNDEFINED_CATEGORY = 'shopping_undefined_category'

// how many pages of the list are asked for at once
const PARALLEL_PAGES = 4

export const useShoppingStore = defineStore(_STORE_ID, () => {
    let globalEntriesMap = ref(new Map<number, ShoppingListEntry>)
    let supermarketCategories = ref([] as SupermarketCategory[])
    let supermarkets = ref([] as Supermarket[])
    let shoppingLists = ref([] as ShoppingList[])

    // internal
    let currentlyUpdating = ref(false)
    let initialized = ref(false)
    // the last full load did not get everything: what is shown may be short
    let loadFailed = ref(false)

    let autoSyncLastTimestamp = ref(new Date('1970-01-01'))
    let autoSyncHasFocus = ref(true)
    let autoSyncTimeoutId = ref(0)

    // these lists are read page by page, an older load can finish after a newer one
    const startCategoryLoad = useLatestRequest()
    const startSupermarketLoad = useLatestRequest()
    const startShoppingListLoad = useLatestRequest()

    let undoStack = ref([] as ShoppingOperationHistoryEntry[])
    let queueTimeoutId = ref(-1)
    let itemCheckSyncQueue = shallowRef([] as IShoppingSyncQueueEntry[])
    let syncQueueRunning = ref(false)

    let entriesByGroup = shallowRef([] as IShoppingListCategory[])
    let entriesByGroupMealPlan = shallowRef([] as IShoppingListCategory[])
    let selectedMealPlan = ref<number | undefined>(undefined)

    /**
     * update the variable that displays the shopping list
     * split from getEntriesStructure so its reusable for meal plan
     */
    function updateEntriesStructure() {
        entriesByGroup.value = getEntriesStructure()

        if (selectedMealPlan.value != undefined) {
            entriesByGroupMealPlan.value = getEntriesStructure(selectedMealPlan.value)
        }
    }

    /**
     * build a multi-level data structure ready for display from shopping list entries
     * group by selected grouping key
     */
    function getEntriesStructure(mealPlanId: number | undefined = undefined) {
        let structure = {} as IShoppingList
        structure.categories = new Map<string, IShoppingListCategory>

        const deviceSettings = useUserPreferenceStore().deviceSettings

        if (deviceSettings.shopping_selected_grouping === ShoppingGroupingOptions.CATEGORY && deviceSettings.shopping_selected_supermarket != null) {
            deviceSettings.shopping_selected_supermarket.categoryToSupermarket.forEach(cTS => {
                structure.categories.set(cTS.category.name, {'name': cTS.category.name, 'foods': new Map<number, IShoppingListFood>} as IShoppingListCategory)
            })
        }

        let orderedStructure = [] as IShoppingListCategory[]

        // build structure
        globalEntriesMap.value.forEach(shoppingListEntry => {
            if (isEntryVisible(shoppingListEntry, deviceSettings)) {
                if (mealPlanId == undefined || shoppingListEntry.listRecipe && shoppingListEntry.listRecipeData.mealplan == mealPlanId) {
                    structure = updateEntryInStructure(structure, shoppingListEntry)
                }
            }
        })

        // ordering
        let undefinedCategoryGroup = structure.categories.get(UNDEFINED_CATEGORY)
        if (undefinedCategoryGroup != null) {
            orderedStructure.push(undefinedCategoryGroup)
            structure.categories.delete(UNDEFINED_CATEGORY)
        }

        if (deviceSettings.shopping_selected_grouping === ShoppingGroupingOptions.CATEGORY && deviceSettings.shopping_selected_supermarket != null) {
            deviceSettings.shopping_selected_supermarket.categoryToSupermarket.forEach(cTS => {
                if (structure.categories.has(cTS.category.name)) {
                    let category = structure.categories.get(cTS.category.name)
                    if (category && category.foods.size > 0) {
                        orderedStructure.push(category)
                    }
                    structure.categories.delete(cTS.category.name)
                }
            })
        }

        if(!(useUserPreferenceStore().deviceSettings.shopping_selected_grouping == ShoppingGroupingOptions.CATEGORY && useUserPreferenceStore().deviceSettings.shopping_show_selected_supermarket_only)){
            const remaining = Array.from(structure.categories.values()).filter(category => category.foods.size > 0)
            remaining.sort((a, b) => a.name.localeCompare(b.name))
            orderedStructure.push(...remaining)
        }

        return orderedStructure
    }

    /**
     * updates a given entry within the precalculated shopping list structure
     * CANNOT handle anything besides checked state and shopping lists (e.g. category does not work)
     * @param entry
     */
    function updateEntryInShoppingList(entry: ShoppingListEntry) {
        //TODO this only works well when checking and even then the render thread seems to be faster
        // TODO showing the different render state before this code is able to remove the entry


        // predictive update of entry directly in render structure
        entriesByGroup.value.forEach((sLC, sLCIndex) => {
            sLC.foods.forEach(sLF => {
                sLF.entries.forEach(sLE => {
                    if (sLE.id == entry.id) {
                        sLE.checked = entry.checked
                        sLE.shoppingLists = entry.shoppingLists

                        if (!isEntryVisible(sLE, useUserPreferenceStore().deviceSettings)) {
                            sLF.entries.delete(sLE.id!)
                        }
                    }
                })
                if (sLF.entries.size == 0) {
                    sLC.foods.delete(sLF.food.id!)
                }
            })
            if (sLC.foods.size == 0) {
                entriesByGroup.value.splice(sLCIndex, 1)
            }
        })
    }

    /**
     * get the total number of foods in the shopping list
     * since entries are always grouped by food, it makes no sense to display the entry count anywhere
     */
    let totalFoods = computed(() => {
        let count = 0
        if (initialized.value) {
            entriesByGroup.value.forEach(category => {
                count += category.foods.size
            })
        }
        return count
    })

    /**
     * checks if failed items are contained in the sync queue
     */
    function hasFailedItems() {
        for (let i in itemCheckSyncQueue.value) {
            if (itemCheckSyncQueue.value[i]['status'] === 'syncing_failed_before' || itemCheckSyncQueue.value[i]['status'] === 'waiting_failed_before') {
                return !syncQueueRunning.value
            }
        }
        return false
    }

    /**
     * Retrieves all shopping related data (shopping list entries, supermarkets, supermarket categories and shopping list recipes) from API
     * @param mealPlanId optionally filter by mealplan ID and only load entries associated with that
     */
    function refreshFromAPI(mealPlanId?: number) {
        if (!currentlyUpdating.value) {
            currentlyUpdating.value = true
            loadFailed.value = false
            const syncedAt = autoSyncLastTimestamp.value
            autoSyncLastTimestamp.value = new Date();

            let requestParameters = {pageSize: 50, page: 1} as ApiShoppingListEntryListRequest
            let shown: Map<number, ShoppingListEntry> | undefined
            if (mealPlanId) {
                requestParameters.mealplan = mealPlanId
            } else {
                // only clear local entries when not given a meal plan to not accidentally filter the shopping list
                if (initialized.value) shown = globalEntriesMap.value
                globalEntriesMap.value = new Map<number, ShoppingListEntry>
                initialized.value = false
            }

            recLoadShoppingListEntries(requestParameters, syncedAt, shown)

            loadWholeList(startCategoryLoad, (page, pageSize) => api().apiSupermarketCategoryList({page, pageSize}), rows => supermarketCategories.value = rows)
            loadWholeList(startSupermarketLoad, (page, pageSize) => api().apiSupermarketList({page, pageSize}), rows => supermarkets.value = rows)
        }
    }

    /**
     * load every page of a list, unless a newer load of it has started meanwhile
     */
    function loadWholeList<T>(startRequest: () => () => boolean, fetchPage: (page: number, pageSize: number) => Promise<{count?: number, results?: T[]}>, assign: (rows: T[]) => void) {
        const isLatest = startRequest()
        fetchAllPages(fetchPage).then(rows => {
            if (isLatest()) assign(rows)
        }).catch(err => {
            if (isLatest()) useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        })
    }

    /**
     * recursively load shopping list entries from paginated api
     * @param requestParameters
     * @param syncedAt where auto sync asked from before this load: it goes back there if the load fails
     * @param shown the list that was on screen before a reload: what did not load again is taken from it
     */
    async function recLoadShoppingListEntries(requestParameters: ApiShoppingListEntryListRequest, syncedAt: Date, shown?: Map<number, ShoppingListEntry>) {
        const loadPage = async (page: number) => {
            const r = await api().apiShoppingListEntryList({...requestParameters, page})
            // bulk assign to avoid unnecessary reactivity updates
            globalEntriesMap.value = new Map([...globalEntriesMap.value, ...r.results.map(e => [e.id!, e] as const)])
            return r
        }

        const failed = () => {
            loadFailed.value = true
            autoSyncLastTimestamp.value = syncedAt
        }

        try {
            const first = await loadPage(1)
            if (first.next) {
                const pages = Math.ceil(first.count / requestParameters.pageSize!)
                // a few at a time, not the whole list at once
                for (let page = 2; page <= pages; page += PARALLEL_PAGES) {
                    const results = await Promise.allSettled(Array.from({length: Math.min(PARALLEL_PAGES, pages - page + 1)}, (_, i) => loadPage(page + i)))
                    // a failed page is reported, the others are still shown
                    results.forEach(result => {
                        if (result.status === 'rejected') {
                            failed()
                            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, result.reason)
                        }
                    })
                }
            }
            if (loadFailed.value && shown) {
                globalEntriesMap.value = new Map([...shown, ...globalEntriesMap.value])
            }
            updateEntriesStructure()
            initialized.value = true
        } catch (err) {
            failed()
            if (shown) {
                globalEntriesMap.value = shown
                updateEntriesStructure()
                initialized.value = true
            }
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        } finally {
            currentlyUpdating.value = false
        }
    }

    /**
     * perform auto sync request to special endpoint returning only entries changed since last auto sync
     */
    function autoSync() {
        if (!currentlyUpdating.value && autoSyncHasFocus.value && !hasFailedItems()) {
            currentlyUpdating.value = true

            api().apiShoppingListEntryList({updatedAfter: autoSyncLastTimestamp.value}).then((r) => {
                autoSyncLastTimestamp.value = r.timestamp!
                r.results.forEach((e) => {
                    globalEntriesMap.value.set(e.id!, e)
                })
                if (r.results.length > 0) {
                    updateEntriesStructure()
                }
                currentlyUpdating.value = false
            }).catch((err: any) => {
                currentlyUpdating.value = false
            })
        }
    }

    /**
     * creates new ShoppingListEntry in database and updates it in store
     * @param object entry to create
     * @param undo if the user should be able to undo the change or not
     */
    function createObject(object: ShoppingListEntry, undo: boolean) {
        return api().apiShoppingListEntryCreate({shoppingListEntry: object}).then((r) => {
            globalEntriesMap.value.set(r.id!, r)
            updateEntriesStructure()
            if (undo) {
                registerChange("CREATE", [r])
            }
            return r
        }).catch((err) => {
            useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
            return undefined
        })
    }

    /**
     * update existing entry object and updated_at timestamp
     * updates data in store
     * IMPORTANT: always use this method to update objects to keep client state consistent
     * @param object entry object to update
     * @return {Promise<ShoppingListEntry>} promise of updating call to subscribe to
     */
    function updateObject(object: ShoppingListEntry) {
        // sets the update_at timestamp on the client to prevent auto sync from overriding with older changes
        // moment().format() yields locale aware datetime without ms 2024-01-04T13:39:08.607238+01:00
        //Vue.set(object, 'updated_at', moment().format())
        // object.updatedAt = DateTime.toLocaleString()
        // TODO setting timestamp on the client does not make sense because client and server clock might be out of sync and field will be overridden by server anyway

        return api().apiShoppingListEntryUpdate({id: object.id!, shoppingListEntry: object}).then((r) => {
            globalEntriesMap.value.set(r.id!, r)
        }).catch((err) => {
            useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        })
    }


    /**
     * delete shopping list entry object from DB and store
     * @param object entry object to delete
     * @param undo if the user should be able to undo the change or not
     * @return whether it is gone from the server (deleted now, or already before: a 404); a failure is reported here
     */
    function deleteObject(object: ShoppingListEntry, undo: boolean) {
        return api().apiShoppingListEntryDestroy({id: object.id!}).then((r) => {
            globalEntriesMap.value.delete(object.id!)
            // Rebuild the display from the (now-updated) source. The previous in-place surgery
            // mutated the entriesByGroup shallowRef without reassigning its value or calling
            // triggerRef in the multi-entry case, so the deleted row stayed on screen until a
            // refresh (D01). updateEntriesStructure() reassigns the value, which always re-renders.
            updateEntriesStructure()

            if (undo) {
                registerChange("DESTROY", [object])
            }
            return true
        }).catch((err) => {
            useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
            return err instanceof ResponseError && err.response.status === 404
        })
    }

    /**
     * returns a distinct list of recipes associated with unchecked shopping list entries
     */
    function getAssociatedRecipes(): ShoppingListRecipe[] {
        let recipes = [] as ShoppingListRecipe[]

        globalEntriesMap.value.forEach(e => {
            if (e.listRecipe != null && recipes.findIndex(x => x.id == e.listRecipe) == -1 && isEntryVisible(e, useUserPreferenceStore().deviceSettings)) {
                recipes.push(e.listRecipeData)
            }
        })

        return recipes
    }


    /**
     * get the key (name) of the IShoppingListCategory that an entry belongs to
     * @param object
     */
    function getEntryCategoryKey(object: ShoppingListEntry) {
        let group = useUserPreferenceStore().deviceSettings.shopping_selected_grouping
        let groupingKey = UNDEFINED_CATEGORY

        if (group == ShoppingGroupingOptions.CATEGORY && object.food != null && object.food.supermarketCategory != null) {
            groupingKey = object.food?.supermarketCategory?.name
        } else if (group == ShoppingGroupingOptions.CREATED_BY) {
            groupingKey = object.createdBy.displayName
        } else if (group == ShoppingGroupingOptions.RECIPE && object.listRecipeData != null) {
            if (object.listRecipeData.recipeData != null) {
                groupingKey = object.listRecipeData.recipeData.name
                if (object.listRecipeData.mealPlanData != null) {
                    groupingKey += ' - ' + object.listRecipeData.mealPlanData.mealType.name + ' - ' + DateTime.fromJSDate(object.listRecipeData.mealPlanData.fromDate).toLocaleString(DateTime.DATE_SHORT)
                }
            }
        }

        return groupingKey
    }


    /**
     * puts an entry into the appropriate group of the IShoppingList datastructure
     * if a group does not yet exist and the sorting is not set to category with selected supermarket only, it will be created
     * @param structure
     * @param entry
     */
    function updateEntryInStructure(structure: IShoppingList, entry: ShoppingListEntry) {
        let groupingKey = getEntryCategoryKey(entry)

        if (!structure.categories.has(groupingKey)) {
            structure.categories.set(groupingKey, {'name': groupingKey, 'foods': new Map<number, IShoppingListFood>} as IShoppingListCategory)
        }
        if (structure.categories.has(groupingKey)) {
            if (!structure.categories.get(groupingKey)!.foods.has(entry.food.id!)) {
                structure.categories.get(groupingKey)!.foods.set(entry.food.id!, {
                    food: entry.food,
                    entries: new Map<number, ShoppingListEntry>
                } as IShoppingListFood)
            }
            structure.categories.get(groupingKey)!.foods.get(entry.food.id!)!.entries.set(entry.id!, entry)
        }

        return structure
    }

    /**
     * function to handle user checking or unchecking a set of entries
     * @param {{}} entries set of entries
     * @param checked boolean to set checked state of entry to
     * @param undo if the user should be able to undo the change or not
     */
    function setEntriesCheckedState(entries: ShoppingListEntry[], checked: boolean, undo: boolean) {
        if (undo) {
            registerChange((checked ? 'CHECKED' : 'UNCHECKED'), entries)
        }
        let entryIdList: number[] = []
        entries.forEach(entry => {
            entry.checked = checked
            globalEntriesMap.value.set(entry.id!, entry)
            entryIdList.push(entry.id!)
        })

        // not ideal to recalculate everything but its a quick fix
        // TODO special function just for checked state refreshing
        updateEntriesStructure()

        itemCheckSyncQueue.value.push({
            ids: entryIdList,
            checked: checked,
            status: 'waiting',
        } as IShoppingSyncQueueEntry)

        runSyncQueue(100)
    }

    /**
     * go through the list of queued requests and try to run them
     * add request back to queue if it fails due to offline or timeout
     * Do NOT call this method directly, always call using runSyncQueue method to prevent simultaneous runs
     * @private
     */
    async function _replaySyncQueue() {
        // one run at a time, one request after another: what is ticked meanwhile is picked up when this run is done
        if (syncQueueRunning.value) return
        if (navigator.onLine || document.location.href.includes('localhost')) {
            const updatedEntries = new Map<number, ShoppingListEntry>()
            // an entry is found by itself when it is done: the queue changes while requests are on their way
            const remove = (entry: IShoppingSyncQueueEntry) => itemCheckSyncQueue.value.splice(itemCheckSyncQueue.value.indexOf(entry), 1)

            syncQueueRunning.value = true
            for (const entry of [...itemCheckSyncQueue.value]) {
                entry['status'] = ((entry['status'] === 'waiting_failed_before') ? 'syncing_failed_before' : 'syncing')
                try {
                    const r = await api().apiShoppingListEntryBulkCreate({shoppingListEntryBulk: entry}, {})
                    entry.ids.forEach(id => {
                        let e = globalEntriesMap.value.get(id)
                        if (e) {
                            // updatedAt is server-managed (readonly) on the generated type, but this
                            // is the store deliberately syncing its own cached copy to the server's
                            // response timestamp after a successful write - not an external mutation.
                            (e as any).updatedAt = r.timestamp
                            updatedEntries.set(id, e)
                        }
                    })
                    remove(entry)
                } catch (err: any) {
                    if (err.name === "FetchError") {
                        entry['status'] = 'waiting_failed_before'
                        break  // offline: the ones behind it wait for it, so they arrive in the order they were ticked
                    }
                    remove(entry)
                    useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
                }
            }

            // only what is still there: an entry can be deleted while the queue is being sent
            globalEntriesMap.value = new Map([...globalEntriesMap.value, ...[...updatedEntries].filter(([id]) => globalEntriesMap.value.has(id))])
            syncQueueRunning.value = false
            //TODO proper function to splice/update structure as needed
            //useShoppingStore().updateEntriesStructure()
            if (itemCheckSyncQueue.value.length > 0) {
                runSyncQueue(500)
            }
        } else {
            // try again if internet after a few seconds
            runSyncQueue(5000)
        }
    }

    /**
     * manages running the replaySyncQueue function after the given timeout
     * calling this function might cancel a previously created timeout
     * @param timeout time in ms after which to run the replaySyncQueue function
     */
    function runSyncQueue(timeout: number) {
        clearTimeout(queueTimeoutId.value)

        queueTimeoutId.value = window.setTimeout(() => {
            _replaySyncQueue()
        }, timeout)
    }

    /**
     * function to handle user "delaying" and "undelaying" shopping entries
     * @param {{}} entries set of entries
     * @param delay if entries should be delayed or if delay should be removed
     * @param undo if the user should be able to undo the change or not
     */
    function setEntriesDelayedState(entries: ShoppingListEntry[], delay: boolean, undo: boolean) {
        let delay_hours = useUserPreferenceStore().userSettings.defaultDelay!
        let delayDate = new Date(Date.now() + delay_hours * (60 * 60 * 1000))

        if (undo) {
            registerChange((delay ? 'DELAY' : 'UNDELAY'), entries)
        }
        entries.forEach(entry => {
            entry.delayUntil = (delay ? delayDate : new Date('1970-01-01'))
            globalEntriesMap.value.set(entry.id!, entry)
        })

        // the screen reads the pre-built grouped list: rebuild it now so postponed entries leave (or come back to) it
        // right away instead of waiting for the saves or the next refresh - same as checking an entry off does
        updateEntriesStructure()

        Promise.all(entries.map(entry => updateObject(entry))).then(() => updateEntriesStructure())
    }

    /**
     * ignore all foods of the given entries for shopping in the future and check associated entries from the list
     * @param ignored if the food should be ignored or not ignored (for undo)
     * @param {{}} entries set of entries associated with food to set checked
     * @param undo if the user should be able to undo the change or not
     */
    function setFoodIgnoredState(entries: ShoppingListEntry[], ignored: boolean, undo: boolean) {
        if (undo) {
            registerChange((ignored ? 'IGNORE' : 'UNIGNORE'), entries)
        }

        let foods = [] as FoodShopping[]

        entries.forEach(e => {
            if (!foods.includes(e.food!)) {
                foods.push(e.food!)
            }
        })

        setEntriesCheckedState(entries, ignored, false)

        foods.forEach(food => {
            // only the flag: the food here is the shopping list's copy of it, which may be out of date
            api().apiFoodPartialUpdate({id: food.id!, patchedFood: {ignoreShopping: ignored}}).catch(err => {
                useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
            })
        })
    }

    /**
     * delete list of entries
     * @param {{}} entries set of entries
     */
    function deleteEntries(entries: ShoppingListEntry[]) {
        entries.forEach((entry) => {
            deleteObject(entry, false)
        })
    }

    function deleteShoppingListRecipe(shopping_list_recipe_id: number) {
        globalEntriesMap.value.forEach(entry => {
            if (entry.listRecipe == shopping_list_recipe_id) {
                globalEntriesMap.value.delete(entry.id!)
            }
        })

        api().apiShoppingListRecipeDestroy({id: shopping_list_recipe_id}).then((x) => {
            // no need to update anything, entries were already removed
        }).catch((err) => {
            useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
        })
    }


    /**
     * register the change to a set of entries to allow undoing it
     * throws an Error if the operation type is not known
     * @param type the type of change to register. This determines what undoing the change does. (CREATE->delete object,
     *              CHECKED->uncheck entry, UNCHECKED->check entry, DELAY->remove delay)
     * @param {{}} entries set of entries
     */
    function registerChange(type: ShoppingOperationHistoryType, entries: ShoppingListEntry[]) {
        undoStack.value.push({'type': type, 'entries': entries} as ShoppingOperationHistoryEntry)
    }

    /**
     * add a note to the history that cannot be undone (e.g. foods added to the pantry), so the history stays honest
     * about what happened; undo skips it
     */
    function registerNote(type: ShoppingOperationHistoryType, count: number) {
        undoStack.value.push({'type': type, 'entries': [], 'count': count} as ShoppingOperationHistoryEntry)
    }

    function isUndoable(item: ShoppingOperationHistoryEntry) {
        return !NOT_UNDOABLE_HISTORY_TYPES.includes(item.type)
    }

    /** if there is anything left that undo can revert (notes do not count) */
    const canUndo = computed(() => undoStack.value.some(isUndoable))

    /**
     * takes the newest undoable item from the undo stack and reverts it; notes are left where they are
     */
    function undoChange() {
        for (let i = undoStack.value.length - 1; i >= 0; i--) {
            if (isUndoable(undoStack.value[i])) {
                const [item] = undoStack.value.splice(i, 1)
                revertChange(item)
                return
            }
        }
    }

    /**
     * undo back through the history item at the given index (oldest first), newest first; notes in between stay
     * @param index index in undoStack; a note cannot be undone, so nothing happens for it
     */
    function undoUntil(index: number) {
        if (index < 0 || index >= undoStack.value.length || !isUndoable(undoStack.value[index])) return
        for (let i = undoStack.value.length - 1; i >= index; i--) {
            if (!isUndoable(undoStack.value[i])) continue
            const [item] = undoStack.value.splice(i, 1)
            revertChange(item)
        }
    }

    function revertChange(item: ShoppingOperationHistoryEntry) {
        const type = item['type']
        const entries = item['entries']

        if (type === 'CHECKED' || type === 'UNCHECKED') {
            setEntriesCheckedState(entries, (type === 'UNCHECKED'), false)
        } else if (type === 'DELAY' || type === 'UNDELAY') {
            setEntriesDelayedState(entries, (type === 'UNDELAY'), false)
        } else if (type === 'CREATE') {
            for (let i in entries) {
                let e = entries[i]
                deleteObject(e, false)
            }
        } else if (type === 'DESTROY') {
            for (let i in entries) {
                let e = entries[i]
                createObject(e, false)
            }
        } else if (type === 'IGNORE' || type === 'UNIGNORE') {
            setFoodIgnoredState(entries, (type === 'UNIGNORE'), false)
        } else if (type === 'SCALE' && item.amounts) {
            const originalAmounts = item.amounts
            entries.forEach((e, i) => {
                e.amount = originalAmounts[i]
                globalEntriesMap.value.set(e.id!, e)
            })
            updateEntriesStructure()
            Promise.all(entries.map(e => updateObject(e))).then(() => updateEntriesStructure())
        } else if (type === 'LISTS' && item.lists) {
            revertShoppingListsAdded(item.lists)
        } else if (type === 'LISTS_SET' && item.previousLists) {
            revertShoppingListsSet(item.previousLists)
        } else if (type === 'CATEGORY' && item.categories) {
            revertCategories(item.entries, item.categories)
        }
    }

    /** remove each list again from just the entries that gained it; entries that were already on it keep it */
    function revertShoppingListsAdded(added: { list: ShoppingList, entries: ShoppingListEntry[] }[]) {
        added.forEach(({list, entries}) => {
            if (entries.length === 0) return
            entries.forEach(e => e.shoppingLists = (e.shoppingLists ?? []).filter(l => l.id !== list.id))
            api().apiShoppingListEntryBulkCreate({
                shoppingListEntryBulk: {ids: entries.map(e => e.id!), shoppingListsRemove: [list.id!]}
            }).catch(err => {
                useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
            })
        })
        updateEntriesStructure()
    }

    /** put each food back to the category it had, one batch call per previous category */
    function revertCategories(entries: ShoppingListEntry[], categories: { food: FoodShopping, previous: SupermarketCategory | null | undefined }[]) {
        const foodsByCategory = new Map<number | null, number[]>()
        categories.forEach(({food, previous}) => {
            (food as any).supermarketCategory = previous
            entries.filter(e => e.food?.id === food.id).forEach(e => (e.food as any).supermarketCategory = previous)
            const key = previous?.id ?? null
            foodsByCategory.set(key, [...(foodsByCategory.get(key) ?? []), food.id!])
        })
        updateEntriesStructure()

        foodsByCategory.forEach((foodIds, categoryId) => {
            api().apiFoodBatchUpdateUpdate({foodBatchUpdate: {foods: foodIds, category: categoryId} as FoodBatchUpdate}).catch(err => {
                useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
            })
        })
    }

    /**
     * change the supermarket category of foods
     * @param undo if the user should be able to undo the change; undoing restores each food's previous category
     */
    function updateCategories(shoppingListFoods: IShoppingListFood[], category: SupermarketCategory, undo: boolean = false) {
        const foodIds: number[] = []
        if (undo) {
            undoStack.value.push({
                'type': 'CATEGORY',
                'entries': shoppingListFoods.flatMap(sLF => Array.from(sLF.entries.values())),
                'categories': shoppingListFoods.map(sLF => ({food: sLF.food as FoodShopping, previous: (sLF.food as any).supermarketCategory}))
            } as ShoppingOperationHistoryEntry)
        }
        shoppingListFoods.forEach(sLF => {
            // supermarketCategory is server-managed (readonly) on the generated type; this is an
            // optimistic local cache update ahead of the API call below, same pattern as the
            // updatedAt sync elsewhere in this store - not an external mutation.
            (sLF.food as any).supermarketCategory = category
            sLF.entries.forEach(e => (e.food as any).supermarketCategory = category)
            foodIds.push(sLF.food.id!)
        })

        useShoppingStore().updateEntriesStructure()

        // FoodBatchUpdate's generated type marks substituteAdd/Remove/Set and inheritFields*
        // as required, but this endpoint already ships without them (this cast changes no
        // runtime behavior - see the substituteAdd/Set discussion, it's a schema/backend drift,
        // not something to paper over by guessing at Add/Remove/Set semantics here).
        api().apiFoodBatchUpdateUpdate({foodBatchUpdate: {foods: foodIds, category: category?.id ?? null} as FoodBatchUpdate}).then(r => {
            useMessageStore().addPreparedMessage(PreparedMessage.UPDATE_SUCCESS)
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        })
    }

    /**
     * multiply the amount of each entry by a factor and save each one (there is no bulk amount endpoint)
     * @param entries entries to scale
     * @param factor 2 doubles, 0.5 halves
     * @param undo if the user should be able to undo the change; undoing restores the exact previous amounts
     */
    function scaleEntries(entries: ShoppingListEntry[], factor: number, undo: boolean) {
        if (undo) {
            undoStack.value.push({'type': 'SCALE', 'entries': entries, 'amounts': entries.map(e => e.amount)} as ShoppingOperationHistoryEntry)
        }
        entries.forEach(entry => {
            entry.amount = entry.amount * factor
            globalEntriesMap.value.set(entry.id!, entry)
        })
        // rebuild the grouped list the screen reads, so the lines show the new amounts right away
        updateEntriesStructure()
        return Promise.all(entries.map(entry => updateObject(entry))).then(results => {
            updateEntriesStructure()
            return results
        })
    }

    /**
     * add the given shopping lists to the entries, keeping the lists each entry is already on
     * @param undo if the user should be able to undo the change; undoing removes each list only from the entries that gained it
     */
    function addEntriesToShoppingLists(entries: ShoppingListEntry[], shoppingLists: ShoppingList[], undo: boolean = false) {
        if (undo) {
            undoStack.value.push({
                'type': 'LISTS',
                'entries': entries,
                'lists': shoppingLists.map(list => ({list, entries: entries.filter(e => !(e.shoppingLists ?? []).some(existing => existing.id === list.id))}))
            } as ShoppingOperationHistoryEntry)
        }
        entries.forEach(entry => {
            const merged = [...(entry.shoppingLists ?? [])]
            shoppingLists.forEach(list => {
                if (!merged.some(existing => existing.id === list.id)) merged.push(list)
            })
            entry.shoppingLists = merged
        })

        updateEntriesStructure()

        return api().apiShoppingListEntryBulkCreate({
            shoppingListEntryBulk: {
                ids: entries.map(e => e.id!),
                shoppingListsAdd: shoppingLists.map(sl => sl.id!)
            }
        }).then(() => {
            useMessageStore().addPreparedMessage(PreparedMessage.UPDATE_SUCCESS)
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        })
    }

    /**
     * replace the lists of the entries with the given ones (the server ignores an empty set, so none means remove all)
     * @param undo if the user should be able to undo the change; undoing restores each entry's previous lists
     */
    function updateEntryShoppingLists(entries: ShoppingListEntry[], shoppingLists: ShoppingList[], undo: boolean = false) {
        if (undo) {
            undoStack.value.push({
                'type': 'LISTS_SET',
                'entries': entries,
                'previousLists': entries.map(entry => ({entry, lists: entry.shoppingLists ?? []}))
            } as ShoppingOperationHistoryEntry)
        }
        entries.forEach(sLE => {
            sLE.shoppingLists = shoppingLists
        })

        updateEntriesStructure()

        return setShoppingListsOnServer(entries.map(e => e.id!), shoppingLists).then(() => {
            useMessageStore().addPreparedMessage(PreparedMessage.UPDATE_SUCCESS)
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        })

        //TODO if food update that as well
    }

    /** one bulk call that makes the given lists the only lists of the given entries */
    function setShoppingListsOnServer(entryIds: number[], shoppingLists: ShoppingList[]) {
        return api().apiShoppingListEntryBulkCreate({
            shoppingListEntryBulk: shoppingLists.length > 0
                ? {ids: entryIds, shoppingListsSet: shoppingLists.map(sl => sl.id!)}
                : {ids: entryIds, shoppingListsRemoveAll: true}
        })
    }

    /** put each entry back on the lists it was on, one bulk call per distinct set of lists */
    function revertShoppingListsSet(previous: { entry: ShoppingListEntry, lists: ShoppingList[] }[]) {
        const groups = new Map<string, { ids: number[], lists: ShoppingList[] }>()
        previous.forEach(({entry, lists}) => {
            entry.shoppingLists = lists
            const key = lists.map(l => l.id).sort().join(',')
            const group = groups.get(key) ?? {ids: [], lists}
            group.ids.push(entry.id!)
            groups.set(key, group)
        })
        updateEntriesStructure()
        groups.forEach(group => {
            setShoppingListsOnServer(group.ids, group.lists).catch(err => {
                useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
            })
        })
    }

    /**
     * load the shopping lists
     */
    function loadShoppingLists() {
        loadWholeList(startShoppingListLoad, (page, pageSize) => api().apiShoppingListList({page, pageSize}), rows => shoppingLists.value = rows)
    }

    return {
        UNDEFINED_CATEGORY,
        entries: globalEntriesMap,
        supermarkets,
        supermarketCategories,
        updateEntriesStructure,
        entriesByGroup,
        autoSyncTimeoutId,
        autoSyncHasFocus,
        autoSyncLastTimestamp,
        currentlyUpdating,
        initialized,
        loadFailed,
        hasFailedItems,
        itemCheckSyncQueue,
        undoStack,
        canUndo,
        registerNote,
        undoUntil,
        totalFoods,
        shoppingLists,
        selectedMealPlan,
        refreshFromAPI,
        autoSync,
        retrySync: () => runSyncQueue(0),
        createObject,
        deleteObject,
        updateObject,
        undoChange,
        setEntriesCheckedState,
        setFoodIgnoredState,
        delayEntries: setEntriesDelayedState,
        getAssociatedRecipes,
        getEntriesStructure,
        entriesByGroupMealPlan,
        updateCategories,
        updateEntryShoppingLists,
        addEntriesToShoppingLists,
        scaleEntries,
        loadShoppingLists,
    }
})

// enable hot reload for store
if (import.meta.hot) {
    import.meta.hot.accept(acceptHMRUpdate(useShoppingStore, import.meta.hot))
}