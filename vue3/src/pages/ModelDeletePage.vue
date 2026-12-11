<template>

    <page-header v-if="!loadError">
        <template #actions>
        <v-btn variant="flat" @click="reloadAll()"
               :loading="protectingObjectsLoading||cascadingObjectsLoading||nullingObjectsLoading" prepend-icon="fa-solid fa-arrows-rotate">
            {{ $t('Refresh') }}
        </v-btn>
        </template>
    </page-header>
    <v-container>
        <template v-if="!loadError">
        <v-row v-if="editingObj" density="compact">
            <v-col>
                <v-card>
                    <v-card-title class="text-headline-large">{{ $t('Delete') }} {{ $t(genericModel.model.localizationKey) }}{{ deleteLabel ? ': ' + deleteLabel : '' }}</v-card-title>
                </v-card>
            </v-col>
        </v-row>
        <v-row density="compact" v-if="protectingObjectsCount > 0 || cascadingObjectsCount > 0 || nullingObjectsCount > 0">
            <v-col>
                <v-card>
                    <editor-tabs v-model="tab">
                        <v-tab value="protecting" v-if="protectingObjectsCount > 0">
                            {{ $t('Blocking') }}
                            <template #append>
                                <v-chip size="small">{{ protectingObjectsCount }}</v-chip>
                            </template>
                        </v-tab>
                        <v-tab value="cascading" v-if="cascadingObjectsCount > 0">
                            {{ $t('Cascading') }}
                            <template #append>
                                <v-chip size="small">{{ cascadingObjectsCount }}</v-chip>
                            </template>
                        </v-tab>
                        <v-tab value="nulling" v-if="nullingObjectsCount > 0">
                            {{ $t('Changing') }}
                            <template #append>
                                <v-chip size="small">{{ nullingObjectsCount }}</v-chip>
                            </template>
                        </v-tab>
                    </editor-tabs>
                </v-card>

                <v-tabs-window v-model="tab">
                    <v-tabs-window-item value="protecting">

                        <v-card :title="$t('Blocking')">
                            <v-card-text>
                                {{ $t('BlockingHelp', {type: $t(genericModel.model.localizationKey)}) }}
                                <v-data-table-server
                                    density="compact"
                                    :headers="tableHeaders"
                                    :loading="protectingObjectsLoading"
                                    :items-length="protectingObjectsCount"
                                    :items="protectingObjects"
                                    :items-per-page="pageSize"
                                    :page="protectingPage"
                                    @update:options="loadProtected"
                                >
                                    <template #item.model="{item}">
                                        {{ modelLabel(item.model) }}
                                    </template>
                                    <template #item.name="{item}">
                                        <div class="d-flex align-center cursor-pointer" @click="toggleRelationName(item)">
                                            <span data-test="relation-name" class="relation-name"
                                                  :class="{ 'relation-name--expanded': isRelationNameExpanded(item) }">{{ item.name }}</span>
                                            <v-icon class="relation-name-toggle-icon" size="x-small"
                                                    :icon="isRelationNameExpanded(item) ? 'fa-solid fa-chevron-up' : 'fa-solid fa-chevron-down'"></v-icon>
                                        </div>
                                    </template>
                                    <template #item.actions="{item}">
                                        <v-btn :aria-label="$t('Delete')" :title="$t('Delete')" icon="$delete" variant="plain" size="small" target="_blank"
                                               v-if="canAdvancedDeleteRelated(item.model)"
                                               :to="{name: 'ModelDeletePage', params: {model: item.model, id: item.id}}"></v-btn>
                                        <v-btn :aria-label="$t('Delete')" :title="$t('Delete')" icon="$delete" variant="plain" size="small"
                                               v-if="canSimpleDeleteRelated(item.model)" @click="confirmDeleteRelated(item)">
                                            <v-icon icon="$delete" variant="plain" size="small"></v-icon>
                                        </v-btn>
                                        <v-btn :aria-label="$t('Edit')" :title="$t('Edit')" icon="$edit" variant="plain" size="small" target="_blank"
                                               v-if="canEditRelated(item.model)"
                                               :to="{name: 'ModelEditPage', params: {model: item.model, id: item.id}}"></v-btn>
                                    </template>
                                    <!-- each table pages itself in place with the shared bar (three pinned bars would stack at the bottom) -->
                                    <template #bottom>
                                        <pagination-bar :pinned="false" :page="protectingPage" :items-length="protectingObjectsCount" :items-per-page="pageSize"
                                                        @update:page="loadProtected({page: $event, itemsPerPage: pageSize})"></pagination-bar>
                                    </template>
                                </v-data-table-server>
                            </v-card-text>
                        </v-card>

                    </v-tabs-window-item>
                    <v-tabs-window-item value="cascading">
                        <v-card>
                            <v-card-text>
                                {{ $t('CascadingHelp', {type: $t(genericModel.model.localizationKey)}) }}
                                <v-data-table-server
                                    density="compact"
                                    :headers="tableHeaders"
                                    :loading="cascadingObjectsLoading"
                                    :items-length="cascadingObjectsCount"
                                    :items="cascadingObjects"
                                    :items-per-page="pageSize"
                                    :page="cascadingPage"
                                    @update:options="loadCascading"
                                >
                                    <template #item.model="{item}">
                                        {{ modelLabel(item.model) }}
                                    </template>
                                    <template #item.name="{item}">
                                        <div class="d-flex align-center cursor-pointer" @click="toggleRelationName(item)">
                                            <span data-test="relation-name" class="relation-name"
                                                  :class="{ 'relation-name--expanded': isRelationNameExpanded(item) }">{{ item.name }}</span>
                                            <v-icon class="relation-name-toggle-icon" size="x-small"
                                                    :icon="isRelationNameExpanded(item) ? 'fa-solid fa-chevron-up' : 'fa-solid fa-chevron-down'"></v-icon>
                                        </div>
                                    </template>
                                    <template #item.actions="{item}">
                                        <v-btn :aria-label="$t('Delete')" :title="$t('Delete')" icon="$delete" variant="plain" size="small" target="_blank"
                                               v-if="canAdvancedDeleteRelated(item.model)"
                                               :to="{name: 'ModelDeletePage', params: {model: item.model, id: item.id}}"></v-btn>
                                        <v-btn :aria-label="$t('Delete')" :title="$t('Delete')" icon="$delete" variant="plain" size="small"
                                               v-if="canSimpleDeleteRelated(item.model)" @click="confirmDeleteRelated(item)">
                                            <v-icon icon="$delete" variant="plain" size="small"></v-icon>
                                        </v-btn>
                                        <v-btn :aria-label="$t('Edit')" :title="$t('Edit')" icon="$edit" variant="plain" size="small" target="_blank"
                                               v-if="canEditRelated(item.model)"
                                               :to="{name: 'ModelEditPage', params: {model: item.model, id: item.id}}"></v-btn>
                                    </template>
                                    <!-- each table pages itself in place with the shared bar (three pinned bars would stack at the bottom) -->
                                    <template #bottom>
                                        <pagination-bar :pinned="false" :page="cascadingPage" :items-length="cascadingObjectsCount" :items-per-page="pageSize"
                                                        @update:page="loadCascading({page: $event, itemsPerPage: pageSize})"></pagination-bar>
                                    </template>
                                </v-data-table-server>
                            </v-card-text>
                        </v-card>
                    </v-tabs-window-item>
                    <v-tabs-window-item value="nulling">
                        <v-card>
                            <v-card-text>
                                {{ $t('NullingHelp', {type: $t(genericModel.model.localizationKey)}) }}
                                <v-data-table-server
                                    density="compact"
                                    :headers="tableHeaders"
                                    :loading="nullingObjectsLoading"
                                    :items-length="nullingObjectsCount"
                                    :items="nullingObjects"
                                    :items-per-page="pageSize"
                                    :page="nullingPage"
                                    @update:options="loadNulling"
                                >
                                    <template #item.model="{item}">
                                        {{ modelLabel(item.model) }}
                                    </template>
                                    <template #item.name="{item}">
                                        <div class="d-flex align-center cursor-pointer" @click="toggleRelationName(item)">
                                            <span data-test="relation-name" class="relation-name"
                                                  :class="{ 'relation-name--expanded': isRelationNameExpanded(item) }">{{ item.name }}</span>
                                            <v-icon class="relation-name-toggle-icon" size="x-small"
                                                    :icon="isRelationNameExpanded(item) ? 'fa-solid fa-chevron-up' : 'fa-solid fa-chevron-down'"></v-icon>
                                        </div>
                                    </template>
                                    <template #item.actions="{item}">
                                        <v-btn :aria-label="$t('Delete')" :title="$t('Delete')" icon="$delete" variant="plain" size="small" target="_blank"
                                               v-if="canAdvancedDeleteRelated(item.model)"
                                               :to="{name: 'ModelDeletePage', params: {model: item.model, id: item.id}}"></v-btn>
                                        <v-btn :aria-label="$t('Delete')" :title="$t('Delete')" icon="$delete" variant="plain" size="small"
                                               v-if="canSimpleDeleteRelated(item.model)" @click="confirmDeleteRelated(item)">
                                            <v-icon icon="$delete" variant="plain" size="small"></v-icon>
                                        </v-btn>
                                        <v-btn :aria-label="$t('Edit')" :title="$t('Edit')" icon="$edit" variant="plain" size="small" target="_blank"
                                               v-if="canEditRelated(item.model)"
                                               :to="{name: 'ModelEditPage', params: {model: item.model, id: item.id}}"></v-btn>
                                    </template>
                                    <!-- each table pages itself in place with the shared bar (three pinned bars would stack at the bottom) -->
                                    <template #bottom>
                                        <pagination-bar :pinned="false" :page="nullingPage" :items-length="nullingObjectsCount" :items-per-page="pageSize"
                                                        @update:page="loadNulling({page: $event, itemsPerPage: pageSize})"></pagination-bar>
                                    </template>
                                </v-data-table-server>
                            </v-card-text>
                        </v-card>
                    </v-tabs-window-item>
                </v-tabs-window>


            </v-col>
        </v-row>
        <v-row v-if="genericModel.model.isMerge" density="compact">
            <v-col>
                <v-card class="border-warning border-sm border-opacity-100">
                    <v-card-title>{{ $t('Merge') }}</v-card-title>
                    <v-card-text>
                        {{ $t('MergeInsteadOfDelete', {type: $t(genericModel.model.localizationKey)}) }}
                    </v-card-text>
                    <v-card-actions>
                        <v-btn color="warning" prepend-icon="fa-solid fa-arrows-to-dot">
                            {{ $t('Merge') }}
                            <model-merge-dialog :model="model" :source="[editingObj]"
                                                @change="router.push({name: 'ModelListPage', params: {model: props.model}})"></model-merge-dialog>
                        </v-btn>
                    </v-card-actions>

                </v-card>
            </v-col>
        </v-row>
        <v-row density="compact">
            <v-col>
                <v-card class="border-error border-sm border-opacity-100">
                    <v-card-title>{{ $t('Delete') }}</v-card-title>
                    <v-card-text>
                        {{ $t('delete_confirmation', {source: `${$t(genericModel.model.localizationKey)} ${deleteLabel}`}) }}
                    </v-card-text>
                    <v-card-actions>
                        <v-tooltip location="top" eager :disabled="!(protectingObjectsCount > 0 || genericModel.model.disableDelete)">
                            <template v-slot:activator="{ props: tooltipProps }">
                                <span v-bind="tooltipProps">
                                    <v-btn color="error" prepend-icon="$delete" data-test="model-delete-button" :disabled="protectingObjectsCount > 0 || genericModel.model.disableDelete" @click="deleteObject()" :loading="deleteLoading">{{
                                            $t('Delete')
                                        }}
                                    </v-btn>
                                </span>
                            </template>
                            {{ protectingObjectsCount > 0 ? $t('DeleteBlockedByRelations') : $t('DeleteNotSupportedForModel') }}
                        </v-tooltip>
                    </v-card-actions>

                </v-card>
            </v-col>
        </v-row>
        </template>
        <v-row v-else density="compact">
            <v-col>
                <state-block data-test="model-not-found" :state="loadError === 'notfound' ? 'notfound' : 'error'">
                    <v-btn :to="{name: 'ModelListPage', params: {model}}" color="primary" variant="tonal">{{ $t('Back') }}</v-btn>
                </state-block>
            </v-col>
        </v-row>
    </v-container>

    <action-confirm-dialog ref="confirmDialog"></action-confirm-dialog>
</template>

<script setup lang="ts">
import StateBlock from "@/components/common/StateBlock.vue";
import EditorTabs from "@/components/common/EditorTabs.vue";
import PaginationBar from '@/components/common/PaginationBar.vue'
import PageHeader from '@/components/common/PageHeader.vue'

import {computed, onBeforeMount, onMounted, PropType, ref, shallowRef} from "vue";
import {DateTime} from "luxon";
import {canRouteToModel, EditorSupportedModels, GenericModel, getGenericModelFromString} from "@/types/Models.ts";
import {useTitle} from "@vueuse/core";
import {useI18n} from "vue-i18n";
import {ApiApi, GenericModelReference} from "@/openapi";
import {VDataTableUpdateOptions} from "@/vuetify.ts";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore.ts";
import {useRouter} from "vue-router";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";
import ModelMergeDialog from "@/components/dialogs/ModelMergeDialog.vue";
import ActionConfirmDialog from "@/components/dialogs/ActionConfirmDialog.vue";
import {useDeleteConfirm} from "@/composables/useDeleteConfirm";

const router = useRouter()
const title = useTitle()
const {t, te} = useI18n()
const {confirmDialog, askDelete} = useDeleteConfirm()

const props = defineProps({
    model: {type: String as PropType<EditorSupportedModels>, required: true},
    id: {type: String, required: true},
})

// Compact for narrow screens: the related object's ID is low-value here, and the Name
// column is click-to-expand (see relation-name slot), so the table fits a phone width.
const tableHeaders = [
    {title: t('Model'), key: 'model', nowrap: true},
    {title: t('Name'), key: 'name'},
    {title: t('Actions'), key: 'actions', align: 'end', nowrap: true},
] as const

const genericModel = shallowRef({} as GenericModel)
// Polymorphic: holds whichever model instance `props.model` resolves to (Food, Recipe, Unit, ...)
const editingObj = ref({} as any)

/**
 * human label for the object being deleted; falls back to "#id · created date"
 * (or just "#id") for name-less models so the confirmation is never a dangling colon
 */
function resolveLabel(obj: any): string {
    const label = (genericModel.value?.getLabel?.(obj) ?? '').trim()
    if (label) return label
    if (!obj?.id) return ''
    const created = obj.createdAt
        ? DateTime.fromJSDate(new Date(obj.createdAt)).toLocaleString(DateTime.DATE_MED)
        : ''
    return created ? `#${obj.id} · ${created}` : `#${obj.id}`
}

const deleteLabel = computed(() => resolveLabel(editingObj.value))

// per-row expand state for the (truncated) relation Name column
const expandedRelationNames = ref(new Set<string>())
function relationKey(item: any): string {
    return `${item?.model}-${item?.id}`
}
function isRelationNameExpanded(item: any): boolean {
    return expandedRelationNames.value.has(relationKey(item))
}
function toggleRelationName(item: any) {
    const key = relationKey(item)
    const next = new Set(expandedRelationNames.value)
    next.has(key) ? next.delete(key) : next.add(key)
    expandedRelationNames.value = next
}

const tab = ref('protecting')
const deleteLoading = ref(false)
const loadError = ref<null | 'notfound' | 'error'>(null)

const pageSize = ref(useUserPreferenceStore().deviceSettings.general_tableItemsPerPage)

const protectingObjects = ref([] as GenericModelReference[])
const protectingObjectsCount = ref(0)
const protectingPage = ref(1)
const cascadingPage = ref(1)
const nullingPage = ref(1)
const protectingObjectsLoading = ref(false)

const cascadingObjects = ref([] as GenericModelReference[])
const cascadingObjectsCount = ref(0)
const cascadingObjectsLoading = ref(false)

const nullingObjects = ref([] as GenericModelReference[])
const nullingObjectsCount = ref(0)
const nullingObjectsLoading = ref(false)

/**
 * select model class before mount because template renders (and requests item load) before onMounted is called
 */
onBeforeMount(() => {
    try {
        genericModel.value = getGenericModelFromString(props.model, t) as GenericModel
    } catch (Error) {
        console.error('Invalid model passed to ModelListPage, loading Food instead')
        genericModel.value = getGenericModelFromString('Food', t) as GenericModel
    }
})

onMounted(() => {
    loadObject()
    reloadAll()
})

/**
 * load data for the selected object
 */
function loadObject() {
    genericModel.value.retrieve(Number(props.id)).then(obj => {
        editingObj.value = obj
        title.value = t('DeleteSomething', {item: `${t(genericModel.value.model.localizationKey)} ${resolveLabel(editingObj.value)}`})
    }).catch(err => {
        // a missing object must render a clean not-found state, not the delete
        // form for a phantom object (delete-page analog of RecipeViewPage)
        if (err.response?.status == 404) {
            loadError.value = 'notfound'
        } else {
            loadError.value = 'error'
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        }
    })
}

/**
 * delete the selected object and redirect to model list if successfull
 * (or back to wherever the user came from, if the model has no list route -
 * e.g. RecipeBook, which is excluded from DATABASE_MODELS in favor of /books -
 * pushing to a guarded route the user can't reach would land them on the app's 404)
 */
function deleteObject() {
    deleteLoading.value = true
    genericModel.value.destroy(Number(props.id)).then(() => {
        if (canRouteToModel(props.model, 'list')) {
            router.push({name: 'ModelListPage', params: {model: props.model}})
        } else {
            router.back()
        }
    }).catch((err: any) => {
        useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
    }).finally(() => {
        deleteLoading.value = false
    })
}

/**
 * reload all related endpoints
 * @param cache if reload should occur using cached data or not
 */
function reloadAll(cache: boolean = true) {
    // only advanced-delete models expose apiXProtectingList/CascadingList/NullingList;
    // calling them for others (Space, User, Group, ...) throws on mount
    if (!genericModel.value.model.isAdvancedDelete) return
    loadProtected({page: 1, itemsPerPage: pageSize.value}, cache)
    loadCascading({page: 1, itemsPerPage: pageSize.value}, cache)
    loadNulling({page: 1, itemsPerPage: pageSize.value}, cache)
}

/**
 * load all objects protecting the selected object from being deleted
 * @param options VDataTableUpdateOptions
 * @param cache if reload should occur using cached data or not
 */
function loadProtected(options: VDataTableUpdateOptions, cache: boolean = true) {
    protectingPage.value = options.page
    protectingObjectsLoading.value = true
    genericModel.value.getDeleteProtecting({id: Number(props.id), page: options.page, pageSize: options.itemsPerPage!, cache: cache}).then(r => {
        protectingObjects.value = r.results
        protectingObjectsCount.value = r.count
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }).finally(() => {
        protectingObjectsLoading.value = false
    })
}

/**
 * load all objects that will cascade when the selected model is deleted
 * @param options VDataTableUpdateOptions
 * @param cache if reload should occur using cached data or not
 */
function loadCascading(options: VDataTableUpdateOptions, cache: boolean = true) {
    cascadingPage.value = options.page

    cascadingObjectsLoading.value = true
    genericModel.value.getDeleteCascading({id: Number(props.id), page: options.page, pageSize: options.itemsPerPage!, cache: cache}).then(r => {
        cascadingObjects.value = r.results
        cascadingObjectsCount.value = r.count
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }).finally(() => {
        cascadingObjectsLoading.value = false
    })

}

/**
 * load all objects that will be updated when the selected model is deleted
 * @param options VDataTableUpdateOptions
 * @param cache if reload should occur using cached data or not
 */
function loadNulling(options: VDataTableUpdateOptions, cache: boolean = true) {
    nullingPage.value = options.page

    nullingObjectsLoading.value = true
    genericModel.value.getDeleteNulling({id: Number(props.id), page: options.page, pageSize: options.itemsPerPage!, cache: cache}).then(r => {
        nullingObjects.value = r.results
        nullingObjectsCount.value = r.count
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }).finally(() => {
        nullingObjectsLoading.value = false
    })

}

// item.model is a loose backend-provided string (GenericModelReference.model), not statically
// guaranteed to be one of EditorSupportedModels - these centralize the cast + false-narrowing
// that the 3 delete/edit action buttons need, once each, instead of independently re-calling
// getGenericModelFromString per condition (which can't narrow across separate calls in one v-if).
function relatedModelFor(model: string): GenericModel | false {
    return getGenericModelFromString(model as EditorSupportedModels, t)
}
function canAdvancedDeleteRelated(model: string): boolean {
    const gm = relatedModelFor(model)
    return gm !== false && !!gm.model.isAdvancedDelete
}
function canSimpleDeleteRelated(model: string): boolean {
    const gm = relatedModelFor(model)
    return gm !== false && !gm.model.isAdvancedDelete && !gm.model.disableDelete
}
function canEditRelated(model: string): boolean {
    const gm = relatedModelFor(model)
    return gm !== false && !!gm.model.editorComponent
}

/**
 * the backend names a related object by its model, which for the link table of a many-to-many field (Step_ingredients) has no translation
 */
function modelLabel(model: string): string {
    return te(model) ? t(model) : model.replaceAll('_', ' ')
}

/**
 * asks first, then deletes the related object of a row of the table
 */
async function confirmDeleteRelated(item: {model: string, id?: number, name?: string}) {
    if (await askDelete(modelLabel(item.model), item.name)) {
        deleteRelated(item.model as EditorSupportedModels, item.id!)
    }
}

/**
 * generic model delete function to quickly delete related models
 * @param model
 * @param id
 */
function deleteRelated(model: EditorSupportedModels, id: number) {
    let genericModel = getGenericModelFromString(model, t)
    if (genericModel) {
        genericModel.destroy(id).then(() => {
            reloadAll(false)
        }).catch((err: any) => {
            useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
        })
    }
}

</script>

<style scoped>
/* Relation Name column: full text on wide screens; on a phone, truncate to keep the
   table (incl. the Actions column) on screen, with click-to-expand to the full wrapped text.
   The chevron icon is the only visual signal on touch devices that truncated text is
   tappable - cursor:pointer alone is invisible on touch (no hover state to reveal it). */
.relation-name-toggle-icon {
    display: none;
}

@media (max-width: 600px) {
    .relation-name {
        display: inline-block;
        max-width: 70px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        vertical-align: middle;
    }

    .relation-name.relation-name--expanded {
        white-space: normal;
        overflow: visible;
        word-break: break-word;
    }

    .relation-name-toggle-icon {
        display: inline-block;
        margin-left: 4px;
        opacity: 0.6;
    }
}
</style>