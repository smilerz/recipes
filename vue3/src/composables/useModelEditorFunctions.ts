import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";
import {computed, nextTick, onBeforeMount, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";
import {EditorSupportedModels, GenericModel, getGenericModelFromString} from "@/types/Models";
import {useI18n} from "vue-i18n";
import {ResponseError} from "@/openapi";
import {getNestedProperty} from "@/utils/utils";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import {useTitle} from "@vueuse/core";

// TODO type emit parameter (https://mokkapps.de/vue-tips/emit-event-from-composable)
// TODO alternatively there seems to be a getContext method to get the calling context (good practice?)

export function useModelEditorFunctions<T>(modelName: EditorSupportedModels, emit: any) {

    const loading = ref(true)
    const editingObj = ref({} as T)
    const modelClass = shallowRef({} as GenericModel)

    const editingObjChanged = ref(false)
    let onBeforeSaveCallback: (() => Promise<any> | any) | undefined = undefined
    let onAfterSaveCallback: (() => Promise<any> | any) | undefined = undefined

    const {t} = useI18n()
    const title = useTitle()

    /**
     * watch editing object to detect changes
     * set editingObjChanged to true when a change is detected
     */
    watch(() => editingObj.value, (newValue, oldValue) => {
        if (Object.keys(oldValue).length > 0) {
            editingObjChanged.value = true
        }
    }, {deep: true})

    /**
     * emit the changed state of the object to parent components for display or navigation blocking
     */
    watch(() => editingObjChanged.value, () => {
        emit('changedState', editingObjChanged.value)
    })

    /**
     * before mounting the component UI set the model class based on the given model name
     */
    onBeforeMount(() => {
        // modelName is always a real EditorSupportedModels value at every call site, so
        // getGenericModelFromString can only return `false` for a programming error (an
        // unregistered model name) - not a runtime state this composable needs to handle.
        modelClass.value = getGenericModelFromString(modelName, t) as GenericModel
    })

    onMounted(() => {
        setupPageLeaveWarning()
    })

    // Without this, closing/unmounting the editor (e.g. a create dialog dismissed
    // before any edit) leaves window.onbeforeunload set forever - a global side
    // effect closed over this instance's editingObjChanged, orphaned once the
    // editor itself is gone. The next unrelated hard navigation then gets an
    // unexplained "leave site?" prompt with no editing UI on screen to explain it.
    // Restoring the previous handler (rather than nulling unconditionally) also
    // keeps a nested editor's unmount from clobbering an outer editor's own
    // still-active warning.
    let previousOnBeforeUnload: typeof window.onbeforeunload = null
    onBeforeUnmount(() => {
        window.onbeforeunload = previousOnBeforeUnload
    })

    /**
     * add event listener to page unload event to prevent accidentally closing with unsaved changes
     */
    function setupPageLeaveWarning() {
        previousOnBeforeUnload = window.onbeforeunload
        window.onbeforeunload = (event) => {
            if (editingObjChanged.value) {
                event.returnValue = "this_string_cant_be_empty_because_of_firefox"
                return "this_string_cant_be_empty_because_of_firefox"
            }
        }
    }

    /**
     * apply the defaults to the item given in the itemsDefaults value of the setupState function
     * @param itemDefaults
     */
    function applyItemDefaults(itemDefaults: T) {
        if (Object.keys(itemDefaults as object).length > 0) {
            Object.keys(itemDefaults as object).forEach(k => {
                (editingObj.value as any)[k] = (itemDefaults as any)[k]
            })
        }
    }

    /**
     * if given an item or itemId, sets up the editingObj with that item or loads the data from the API using the ID
     * once finished loading updates the loading state to false, indicating finished initialization
     *
     * @throws Error if an error if neither item or itemId are given and create is disabled
     * @param item item object to set as editingObj
     * @param itemId id of object to be retrieved and set as editingObj
     * @param options optional parameters
     *                      itemDefaults: defaults to be applied to the item if no item is given (type of item)
     *                      newItemFunction: called when no item is given. When overriding you must implement applyItemDefaults if you want them to be applied.
     *                      existingItemFunction: called when some kind of item is passed
     *                      onBeforeSave: called before saving the object. Can return a promise for async operations
     *                      onAfterSave: called after saving the object. Can return a promise for async operations
     * @return promise resolving to either the editingObj or undefined if errored
     */
    function setupState(item: T | null, itemId: number | string | undefined, options: {
                            itemDefaults?: T,
                            newItemFunction?: () => void,
                            existingItemFunction?: () => void,
                            onBeforeSave?: () => Promise<any> | any | void,
                            onAfterSave?: () => Promise<any> | any | void,
                        } = {}
    ): Promise<T | undefined> {

        const {
            itemDefaults = {} as T,
            newItemFunction = () => {
                applyItemDefaults(itemDefaults)
            },
            existingItemFunction = () => {
            },
            onBeforeSave = undefined,
            onAfterSave = undefined
        } = options

        onBeforeSaveCallback = onBeforeSave
        onAfterSaveCallback = onAfterSave

        if (item === null && (itemId === undefined || itemId == '')) {
            // neither item nor itemId given => new item
            if (modelClass.value.model.disableCreate) {
                throw Error('Trying to use a ModelEditor without an item and a model that does not allow object creation!')
            }

            newItemFunction()

            loading.value = false
            title.value = editingObjName()
            editingObjChanged.value = false
            // the defaults were written into the object in place, which the watcher above takes for an edit once it runs
            nextTick(() => {
                editingObjChanged.value = false
            })
            return Promise.resolve(editingObj.value)
        } else if (item !== null) {
            // item is given so return that
            editingObj.value = item
            existingItemFunction()
            loading.value = false
            title.value = editingObjName()
            editingObjChanged.value = false
            return Promise.resolve(editingObj.value)
        } else if (itemId !== undefined && itemId != '') {
            // itemId is given => fetch from server and return item
            loading.value = true

            // itemId might be a string (router parameter) or number (component prop)
            if (typeof itemId == "string") {
                itemId = Number(itemId)
            }
            return modelClass.value.retrieve(itemId).then((r) => {
                editingObj.value = r as T
                existingItemFunction()
                title.value = editingObjName()
                return editingObj.value
            }).catch((err: any) => {
                if (err instanceof ResponseError && err.response.status == 404) {
                    useMessageStore().addPreparedMessage(PreparedMessage.NOT_FOUND)
                    // the requested id doesn't exist - fall back to the same "new item" initialization
                    // used when no id is given at all, so editingObj isn't left as an uninitialized {}
                    newItemFunction()
                    title.value = editingObjName()
                } else {
                    useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
                }
                return Promise.resolve(undefined)
            }).finally(() => {
                loading.value = false
                editingObjChanged.value = false
            })
        }
        return Promise.resolve(undefined)
    }

    /**
     * checks if the object has the ID property, if yes its an update if not its a new object
     */
    function isUpdate() {
        return !!editingObj.value.id;
    }

    /**
     * return the display name for the editingObj instance by concatenating the attributes
     * given in the model type together
     */
    function editingObjName(): string {
        if (!isUpdate()) {
            return t('New') + ' - ' + t(modelClass.value.model.localizationKey)
        }

        let name = ''

        if (editingObj.value.id) {
            name = modelClass.value.getLabel(editingObj.value)
        }

        if (name == '') {
            console.warn('No string keys given model type ', modelName)
            return t(modelClass.value.model.localizationKey)
        }

        return name
    }

    /**
     * saves the edited object in the database
     */
    function saveObject() {
        loading.value = true

        // a refused save leaves the unsaved mark: what was typed is still only here
        let saved = false
        const executeSave = () => {
            if (isUpdate()) {
                return modelClass.value.update(editingObj.value.id, editingObj.value).then((r: T) => {
                    saved = true
                    emit('save', r)
                    editingObj.value = r
                    useMessageStore().addPreparedMessage(PreparedMessage.UPDATE_SUCCESS)
                    if (onAfterSaveCallback) {
                        return Promise.resolve(onAfterSaveCallback()).then(() => r)
                    }
                    return r
                }).catch((err: any) => {
                    console.error(err)
                    useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
                }).finally(() => {
                    if (saved) editingObjChanged.value = false
                    loading.value = false
                })
            } else {
                return modelClass.value.create(editingObj.value).then((r: T) => {
                    saved = true
                    emit('create', r)
                    editingObj.value = r
                    useMessageStore().addPreparedMessage(PreparedMessage.CREATE_SUCCESS)
                    title.value = editingObjName()
                    if (onAfterSaveCallback) {
                        return Promise.resolve(onAfterSaveCallback()).then(() => r)
                    }
                    return r
                }).catch((err: any) => {
                    console.error(err)
                    useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
                }).finally(() => {
                    if (saved) editingObjChanged.value = false
                    loading.value = false
                })
            }
        }

        if (onBeforeSaveCallback) {
            return Promise.resolve(onBeforeSaveCallback()).then(() => {
                return executeSave()
            })
        } else {
            return executeSave()
        }
    }

    /**
     * deletes the editing object from the database
     */
    function deleteObject() {
        loading.value = true

        return modelClass.value.destroy(editingObj.value.id).then((r: any) => {
            emit('delete', editingObj.value)
            editingObj.value = {} as T
        }).catch((err: any) => {
            useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
        }).finally(() => {
            editingObjChanged.value = false
            loading.value = false
        })
    }

    /**
     * what every editor does with the item it is given: set up from it when mounted, and again when the item or id changes (an editor embedded
     * in a page can be pointed at another item from outside). `options` are those of setupState, for what an editor's own fields need.
     *
     * `steps.before` runs ahead of each setup. When it returns a promise the setup waits for it, and is left out, with an error message, if it
     * fails. `steps.after` runs when the setup is done.
     */
    function initialize(props: {item?: T | null, itemId?: number | string, itemDefaults?: T}, options: Parameters<typeof setupState>[2] = {},
                        steps: {before?: () => Promise<unknown> | void, after?: () => void} = {}) {
        const setup = () => {
            const done = setupState(props.item ?? null, props.itemId, {itemDefaults: props.itemDefaults, ...options})
            return steps.after ? done.then(steps.after) : done
        }
        const run = () => {
            const wait = steps.before?.()
            return wait ? wait.then<unknown, unknown>(setup, (err: unknown) => useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)) : setup()
        }
        watch([() => props.item, () => props.itemId], run)
        onMounted(run)
    }

    /**
     * makes a change of the editor's own to the object and then puts the unsaved mark back as it was at the call (the watcher above marks it on
     * its next run, so the mark is put back after that). A change made just before the call, that the watcher has not seen yet, is unmarked too.
     */
    function keepChangedState(change: () => void) {
        const changed = editingObjChanged.value
        change()
        nextTick(() => {
            editingObjChanged.value = changed
        })
    }

    /** closing: tell the parent, and forget the changes so an editor that is opened again does not warn about them */
    function closeEditor() {
        emit('close')
        editingObjChanged.value = false
    }

    /** what ModelEditorBase is given, for `<model-editor-base v-bind="editorBase">`, under the names its template attributes had; an editor that does something more on one of them overrides that key */
    const editorBase = computed(() => ({
        loading: loading.value,
        'is-update': isUpdate(),
        'is-changed': editingObjChanged.value,
        'model-class': modelClass.value,
        'object-name': editingObjName(),
        'editing-object': editingObj.value as any,
        onSave: saveObject,
        onDelete: deleteObject,
        onClose: closeEditor,
    }))

    return {initialize, keepChangedState, setupState, saveObject, deleteObject, isUpdate, editingObjName, applyItemDefaults, loading, editingObj, editingObjChanged, modelClass, editorBase}
}