<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">

        <template #toolbar>
            <tab-strip v-model="tab" :loading="loading">
                <v-tab value="supermarket">{{ $t('Supermarket') }}</v-tab>
                <v-tab value="categories" :disabled="!isUpdate()">{{ $t('Categories') }}</v-tab>
            </tab-strip>
        </template>

        <template #body>
            <v-card-text>
                <v-tabs-window v-model="tab">
                    <v-tabs-window-item value="supermarket">
                        <v-form :disabled="loading">
                            <v-text-field :label="$t('Name')" v-model="editingObj.name"></v-text-field>
                            <v-textarea :label="$t('Description')" v-model="editingObj.description"></v-textarea>
                            <v-text-field :label="$t('Open_Data_Slug')" :hint="$t('open_data_help_text')" persistent-hint v-model="editingObj.openDataSlug" disabled></v-text-field>
                        </v-form>
                    </v-tabs-window-item>

                    <v-tabs-window-item value="categories">
                        <v-row>
                            <v-col cols="0" md="6">
                                <h3>{{ $t('AvailableCategories') }}</h3>

                                <vue-draggable class="mt-4" v-model="availableCategories" handle=".drag-handle" group="categories"
                                >
                                        <v-list-item v-for="element in availableCategories" :key="element.category.id" border>
                                            <template #prepend>
                                                <v-icon class="drag-handle cursor-grab" icon="$dragHandle"></v-icon>
                                            </template>
                                            {{ element.category.name }}
                                            <template #append>
                                                <v-btn color="success" size="small" @click="addCategoryRelation(element)">
                                                    <i class="$create"></i>
                                                </v-btn>
                                            </template>
                                        </v-list-item>
                                </vue-draggable>
                                <v-list-item class="cursor-pointer" border prepend-icon="$create" variant="tonal" base-color="success">
                                    {{ $t('New_Supermarket_Category') }}
                                    <model-edit-dialog model="SupermarketCategory"
                                                       @create="(args: SupermarketCategory) => supermarketCategories.push(args)"></model-edit-dialog>
                                </v-list-item>

                            </v-col>
                            <v-col cols="12" md="6">
                                <h3> {{ $t('SelectedCategories') }} </h3>
                                <vue-draggable
                                    v-model="editingObjectSupermarketCategoriesRelations"
                                    handle=".drag-handle" group="categories"
                                    :empty-insert-threshold="20"
                                    :on-sort="() => sortCategoryRelations()"
                                    :on-add="onCategoryAdded"
                                    :on-remove="onCategoryRemoved"
                                >
                                        <v-list-item v-for="element in editingObjectSupermarketCategoriesRelations" :key="element.category.id" border>
                                            <template #prepend>
                                                <v-icon class="drag-handle cursor-grab" icon="$dragHandle"></v-icon>
                                            </template>
                                            {{ element.category.name }}
                                            <v-chip>{{ element.order }}</v-chip>

                                            <template #append>
                                                <v-btn color="warning" size="small" @click="removeCategoryRelation(element)">
                                                    <i class="fa-solid fa-minus"></i>
                                                </v-btn>
                                            </template>
                                        </v-list-item>
                                </vue-draggable>
                                <v-list class="mt-4">

                                </v-list>
                            </v-col>
                        </v-row>


                    </v-tabs-window-item>
                </v-tabs-window>

            </v-card-text>
        </template>
    </model-editor-base>

</template>

<script setup lang="ts">

import {computed, onMounted, ref, watch} from "vue";
import {ApiApi, Supermarket, SupermarketCategory, SupermarketCategoryRelation} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import TabStrip from "@/components/common/TabStrip.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import {VueDraggable} from "vue-draggable-plus";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import {fetchAllPages} from "@/utils/paging_utils";

const props = defineProps(modelEditorProps<Supermarket>())

const emit = defineEmits(modelEditorEmits)
const {setupState, isUpdate, loading, editingObj, editorBase} = useModelEditorFunctions<Supermarket>('Supermarket', emit)

/**
 * watch prop changes and re-initialize editor
 * required to embed editor directly into pages and be able to change item from the outside
 */
watch([() => props.item, () => props.itemId], () => {
    initializeEditor()
})

// object specific data (for selects/display)
const tab = ref("supermarket")

// all available supermarket categories
const supermarketCategories = ref([] as SupermarketCategory[])

// all relations existing on the editing obj (internal datastructure, UI works with computed/manual list of categories)
const editingObjectSupermarketCategoriesRelations = ref([] as SupermarketCategoryRelation[])


// variable to prevent sorting while some other operation is currently running that would conflict / would make sorting unnecessary (e.g. adding item)
const preventSort = ref(false)

const availableCategories = ref([] as SupermarketCategoryRelation[])

function updateAvailableCategories() {
    availableCategories.value = supermarketCategories.value
        .filter(sc => editingObjectSupermarketCategoriesRelations.value.findIndex(e => e.category.id == sc.id) == -1)
        .map(sc => ({supermarket: editingObj.value.id, category: sc, order: 0} as SupermarketCategoryRelation))
}

watch([supermarketCategories, editingObjectSupermarketCategoriesRelations], updateAvailableCategories, {deep: true})

onMounted(() => {
    initializeEditor()
})

/**
 * component specific state setup logic
 */
function initializeEditor(){
    const api = new ApiApi()

    fetchAllPages((page, pageSize) => api.apiSupermarketCategoryList({page, pageSize})).then(rows => {
        supermarketCategories.value = rows

        setupState(props.item, props.itemId, {
            existingItemFunction: () => {
                // initialize list of supermarket category relations
                editingObjectSupermarketCategoriesRelations.value = editingObj.value.categoryToSupermarket
            },
            itemDefaults: props.itemDefaults,
        })
    })
}

function onCategoryAdded(evt: any) {
    const sCR = editingObjectSupermarketCategoriesRelations.value[evt.newIndex]
    if (sCR) {
        addCategoryRelation(sCR)
    }
}

function onCategoryRemoved(evt: any) {
    const sCR = availableCategories.value[evt.newIndex]
    if (sCR) {
        removeCategoryRelation(sCR)
    }
}

// one change after another, also across two drags; a failed save drops the orders that were queued behind it
let sortSaves: Promise<void> = Promise.resolve()
let sortGeneration = 0

function sortCategoryRelations(startIndex: number = 0) {
    if (preventSort.value) return

    const changed: SupermarketCategoryRelation[] = []
    editingObjectSupermarketCategoriesRelations.value.forEach((sc, index) => {
        if (index >= startIndex) {
            sc.order = index == 0 ? 0 : editingObjectSupermarketCategoriesRelations.value[index - 1].order! + 1
            changed.push({...sc})
        }
    })
    const generation = sortGeneration
    sortSaves = sortSaves.then(() => generation === sortGeneration ? saveOrder(changed) : undefined)
}

async function saveOrder(relations: SupermarketCategoryRelation[]) {
    const api = new ApiApi()
    try {
        for (const sc of relations) {
            await api.apiSupermarketCategoryRelationUpdate({id: sc.id!, supermarketCategoryRelation: sc})
        }
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        sortGeneration++
        // behind what is queued already (a removal), so what is read is what the server ends up with
        sortSaves = sortSaves.then(reloadOrder)
    }
}

/** part of a new order may be saved: show what the server has */
async function reloadOrder() {
    await new ApiApi().apiSupermarketRetrieve({id: editingObj.value.id!})
        .then(r => editingObjectSupermarketCategoriesRelations.value = r.categoryToSupermarket)
        .catch(e => useMessageStore().addError(ErrorMessageType.FETCH_ERROR, e))
    // and what was dragged while it was loading was based on the old list
    sortGeneration++
}

/**
 * add category relation to client list (if not already done by draggable) and to the server
 * if required re-order existing client items so newly inserted items stays at correct order
 * @param sCR SupermarketCategoryRelation to add
 */
function addCategoryRelation(sCR: SupermarketCategoryRelation) {
    let api = new ApiApi()

    preventSort.value = true

    let relationIndex = editingObjectSupermarketCategoriesRelations.value.findIndex(e => e.category.id == sCR.category.id)
    if (relationIndex != -1) {
        if (relationIndex != 0 && editingObjectSupermarketCategoriesRelations.value[relationIndex - 1]) {
            sCR.order = editingObjectSupermarketCategoriesRelations.value[relationIndex - 1].order! + 1
        } else {
            sCR.order = 0
        }
    } else if (editingObjectSupermarketCategoriesRelations.value.length > 0) {
        // item will be added last to list so give it the highest order
        sCR.order = editingObjectSupermarketCategoriesRelations.value[editingObjectSupermarketCategoriesRelations.value.length - 1].order! + 1
    }

    api.apiSupermarketCategoryRelationCreate({supermarketCategoryRelation: sCR}).then(r => {

        // add to / update in client list
        if (relationIndex != -1) {
            // replace with sCR from API response
            editingObjectSupermarketCategoriesRelations.value.splice(relationIndex, 1, r)
        } else {
            // add new to end of the list
            editingObjectSupermarketCategoriesRelations.value.push(r)
        }

        preventSort.value = false
        sortCategoryRelations(relationIndex)
    }).catch((err: any) => {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
        preventSort.value = false
    })
}

/**
 * remove SupermarketCategoryRelation from client list (if not already done by draggable) and from server
 * @param sCR SupermarketCategoryRelation to remove
 */
function removeCategoryRelation(sCR: SupermarketCategoryRelation) {
    let api = new ApiApi()

    // remove from client list
    let relationIndex = editingObjectSupermarketCategoriesRelations.value.findIndex(e => e.category.id == sCR.category.id)
    if (relationIndex != -1) {
        editingObjectSupermarketCategoriesRelations.value.splice(relationIndex, 1)
    }

    // delete on server if ID is present (should always be)
    if (sCR.id) {
        const id = sCR.id
        // behind the saves on their way, which may still name this relation
        sortSaves = sortSaves.then(() => api.apiSupermarketCategoryRelationDestroy({id}).catch((err: any) => {
            useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
        }))
    }
}

</script>

<style scoped>

</style>
