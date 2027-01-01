<template>
    <page-header :title="$t('Ingredient Editor')"></page-header>
    <v-container>
        <v-card :loading="filtersLoading">
            <v-card-text>
                <v-row>
                    <v-col>
                        <closable-help-alert
                            class="mb-2"
                            :text="$t('IngredientEditorHelp')"></closable-help-alert>
                    </v-col>
                </v-row>
                <v-row>
                    <v-col cols="12" md="6">

                        <model-select model="Food" v-model="selectedFood" @update:modelValue="refreshPage()">
                            <template #append>
                                <v-btn icon variant="plain">
                                    <v-icon icon="$menu"></v-icon>
                                    <v-menu activator="parent">
                                        <v-list density="compact">
                                            <v-list-item link prepend-icon="$edit" :disabled="!selectedFood">
                                                {{ $t('Edit') }}
                                                <model-edit-dialog model="Food" :item="selectedFood" activator="parent" @save="(obj: Food) => {selectedFood = obj}"
                                                                   @delete="selectedFood = null; refreshPage()"></model-edit-dialog>
                                            </v-list-item>
                                            <v-list-item link prepend-icon="fa-solid fa-arrows-to-dot" :disabled="!selectedFood">
                                                {{ $t('Merge') }}
                                                <model-merge-dialog :source="selectedFood ? [selectedFood] : []" model="Food"
                                                                    @change="(obj: Food) => {selectedFood = obj;refreshPage()} "></model-merge-dialog>
                                            </v-list-item>

                                            <v-list-item link prepend-icon="$automation" :disabled="!selectedFood">
                                                {{ $t('Automate') }}
                                                <model-edit-dialog model="Automation" activator="parent" :item-defaults="{param1: selectedFood.name, type: 'FOOD_ALIAS'}"
                                                                   v-if="selectedFood"></model-edit-dialog>
                                            </v-list-item>

                                            <v-list-item link prepend-icon="$delete" :disabled="!selectedFood" @click="confirmDeleteFood()" class="text-error">
                                                {{ $t('Delete') }}
                                            </v-list-item>
                                        </v-list>
                                    </v-menu>
                                </v-btn>
                            </template>
                        </model-select>
                    </v-col>
                    <v-col cols="12" md="6">
                        <model-select model="Unit" v-model="selectedUnit" @update:modelValue="refreshPage()">
                            <template #append>
                                <v-btn icon variant="plain">
                                    <v-icon icon="$menu"></v-icon>
                                    <v-menu activator="parent">
                                        <v-list density="compact">
                                            <v-list-item link prepend-icon="$edit" :disabled="!selectedUnit">
                                                {{ $t('Edit') }}
                                                <model-edit-dialog model="Unit" :item="selectedUnit" activator="parent" @save="(obj: Food) => {selectedUnit = obj}"
                                                                   @delete="selectedUnit = null; refreshPage()"></model-edit-dialog>
                                            </v-list-item>
                                            <v-list-item link prepend-icon="fa-solid fa-arrows-to-dot" :disabled="!selectedUnit">
                                                {{ $t('Merge') }}
                                                <model-merge-dialog :source="selectedUnit ? [selectedUnit] : []" model="Unit"
                                                                    @change="(obj: Food) => {selectedUnit = obj;refreshPage()} "></model-merge-dialog>
                                            </v-list-item>
                                            <v-list-item link prepend-icon="$automation" :disabled="!selectedUnit">
                                                {{ $t('Automate') }}
                                                <model-edit-dialog model="Automation" activator="parent" :item-defaults="{param1: selectedUnit.name, type: 'UNIT_ALIAS'}"
                                                                   v-if="selectedUnit"></model-edit-dialog>
                                            </v-list-item>
                                            <v-list-item link prepend-icon="$delete" :disabled="!selectedUnit" @click="confirmDeleteUnit()" class="text-error">
                                                {{ $t('Delete') }}
                                            </v-list-item>
                                        </v-list>
                                    </v-menu>
                                </v-btn>
                            </template>
                        </model-select>
                    </v-col>
                </v-row>
            </v-card-text>
        </v-card>

        <!-- phones: the table scrolls sideways, so Save All cannot live in its last column. It is an action: pinned under the app bar, it
             steps aside while the page scrolls down and is back on the first scroll up -->
        <scroll-chrome-bar v-if="mobile" edge="top" class="mt-2">
            <v-sheet class="save-bar d-flex align-center px-3 py-2" data-test="save-bar" border rounded>
                <v-chip v-if="changedCount > 0" size="small" color="warning" variant="tonal" data-test="unsaved-count">{{ changedCount }} {{ $t('unsaved') }}</v-chip>
                <v-spacer></v-spacer>
                <v-btn size="small" color="success" data-test="save-all-button" :disabled="!hasChanges" @click="updateAllIngredients()">
                    <v-icon icon="$save"></v-icon>
                </v-btn>
            </v-sheet>
        </scroll-chrome-bar>

        <request-state v-if="selectedFood || selectedUnit" class="mt-2" :request="ingredientRead" bar-only/>

        <v-card class="mt-2" ref="tableCard" data-test="ingredient-table" :class="{'table-fade--left': canScrollLeft, 'table-fade--right': canScrollRight}">
            <v-data-table-server
                @update:options="loadItems"
                :items="items"
                :items-length="tableItemCount"
                :items-per-page="tablePageSize"
                :headers="tableHeaders"
                :expanded="items.flatMap((i:Ingredient) => i.id != null ? [String(i.id)] : [])"
                :row-props="rowProps"
                :page="tablePage"
                :loading="ingredientsLoading"
                :hide-no-data="ingredientRead.state === 'error' && !!(selectedFood || selectedUnit)"
                disable-sort
            >
                <template v-slot:header.action="{ column }">
                    <v-btn size="small" color="success" data-test="save-all-button" :disabled="!hasChanges" @click="updateAllIngredients()">
                        <v-icon icon="$save"></v-icon>
                    </v-btn>
                </template>

                <template v-slot:expanded-row="{ columns, item }">
                    <tr>
                        <td :colspan="columns.length">
                            <v-btn variant="outlined" color="secondary" target="_blank" :to="{name: 'RecipeViewPage', params: {id: r.id}}" v-for="r in item.usedInRecipes">
                                {{ r.name }} (#{{ r.id }})
                            </v-btn>
                        </td>
                    </tr>
                </template>

                <template v-slot:item.amount="{ item }">
                    <v-number-input :label="$t('Amount')" v-model="item.amount" inset control-variant="stacked" hide-details :min="0" density="compact"
                                    @update:modelValue="item.changed = true" :precision="2"></v-number-input>
                </template>
                <template v-slot:item.unit="{ item }">
                    <model-select model="Unit" v-model="item.unit" density="compact" hide-details allow-create
                                  @update:modelValue="item.changed = true">
                    </model-select>
                </template>
                <template v-slot:item.food="{ item }">
                    <model-select model="Food" v-model="item.food" density="compact" hide-details allow-create
                                  @update:modelValue="item.changed = true"></model-select>
                </template>
                <template v-slot:item.note="{ item }">
                    <v-text-field v-model="item.note" :title="item.note" class="note-input" :label="$t('Note')" density="compact" hide-details @update:modelValue="item.changed = true"></v-text-field>
                </template>

                <template v-slot:item.rowmenu="{ item }">
                    <v-menu>
                        <template #activator="{ props: menuProps }">
                            <v-btn v-bind="menuProps" data-test="row-menu" icon="$menu" variant="text" size="small" :loading="item.loading" :aria-label="$t('Actions')" :title="$t('Actions')"></v-btn>
                        </template>
                        <v-list density="compact">
                            <v-list-item data-test="row-save" prepend-icon="$save" :title="$t('Save')" :disabled="!item.changed" @click="updateIngredient(item)"></v-list-item>
                            <v-list-item data-test="row-delete" prepend-icon="$delete" class="text-error" @click="confirmDeleteIngredient(item)">
                                {{ $t('Delete') }}
                            </v-list-item>
                        </v-list>
                    </v-menu>
                </template>

                <template v-slot:item.action="{ item }">
                    <v-btn-group density="comfortable">
                        <v-btn size="small" color="success" :loading="item.loading" @click="updateIngredient(item)" :disabled="!item.changed">
                            <v-icon icon="$save"></v-icon>
                        </v-btn>
                        <v-btn size="small" color="error" :loading="item.loading" @click="confirmDeleteIngredient(item)">
                            <v-icon icon="$delete"></v-icon>
                        </v-btn>
                    </v-btn-group>
                </template>

                <!-- the table pages itself in place with the shared bar (it is in a card, which does not pin it) -->
                <template #bottom>
                    <pagination-bar :pinned="false" :page="pagerPage" :items-length="tableItemCount" :items-per-page="tablePageSize" :page-size="tablePageSize"
                                    @update:page="goToPage($event)"
                                    @update:page-size="onTablePageSize"></pagination-bar>
                </template>
            </v-data-table-server>

        </v-card>


    </v-container>

    <action-confirm-dialog ref="confirmDialog"></action-confirm-dialog>
</template>

<script setup lang="ts">
import {useApiRequest} from '@/composables/useApiRequest'
import RequestState from '@/components/common/RequestState.vue'
import {ingredientToString} from "@/utils/model_utils";
import {shoppingNote} from "@/utils/delete_summary";
import {usePageSize} from "@/composables/usePageSize"
import {useHorizontalScrollCue} from "@/composables/useHorizontalScrollCue"
import PaginationBar from '@/components/common/PaginationBar.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'

import ModelSelect from "@/components/inputs/ModelSelect.vue";
import ClosableHelpAlert from "@/components/display/ClosableHelpAlert.vue";
import {ApiIngredientListRequest, Food, Ingredient, Unit} from "@/openapi";
import {api} from "@/api/client";
import {computed, onMounted, type Ref, ref, watch} from "vue";
import {useDisplay} from "vuetify";
import {useI18n} from "vue-i18n";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import {useUrlSearchParams} from "@vueuse/core";
import ActionConfirmDialog from "@/components/dialogs/ActionConfirmDialog.vue";
import {useDeleteConfirm} from "@/composables/useDeleteConfirm";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import ModelMergeDialog from "@/components/dialogs/ModelMergeDialog.vue";
import {VDataTableUpdateOptions} from "@/vuetify.ts";

const {t} = useI18n()
const {confirmDialog, askDelete} = useDeleteConfirm()
const params = useUrlSearchParams('history', {})

type EditorIngredient = Ingredient & { changed: boolean, loading: boolean }

const items = ref([] as EditorIngredient[])

const {mobile} = useDisplay()

const dataHeaders = [
    {title: t('Amount'), key: 'amount', minWidth: '120px', cellProps: {class: 'pr-0'}},
    {title: t('Unit'), key: 'unit', minWidth: '140px', cellProps: {class: 'pr-0'}},
    {title: t('Food'), key: 'food', minWidth: '170px', cellProps: {class: 'pr-0'}},
    {title: t('Note'), key: 'note', minWidth: '140px', cellProps: {class: 'pr-0'}},
]

// phones get the row actions as a menu at the start of the row (visible without scrolling); desktop keeps them in the last column
const tableHeaders = computed(() => mobile.value
    ? [{key: 'rowmenu', width: '1%', noBreak: true}, ...dataHeaders]
    : [...dataHeaders, {key: 'action', width: '1%', noBreak: true, align: 'end' as const}])

const tablePage = ref(1)
const tablePageSize = usePageSize('IngredientEditor')
const tableItemCount = ref(0)

const ingredientRead = useApiRequest(async (signal, request: ApiIngredientListRequest) => {
    return {...await api().apiIngredientList(request, {signal}), page: request.page!}
})
const ingredientsLoading = computed(() => ingredientRead.state === 'loading')
// the page the rows on screen came from: after a failed load it is not the one asked for, and the pager stays with the rows
const shownPage = ref(1)
const pagerPage = computed(() => ingredientsLoading.value ? tablePage.value : shownPage.value)
const filtersLoading = ref(true)

const selectedFood = ref<null | Food>(null)
const selectedUnit = ref<null | Unit>(null)

watch(() => ingredientRead.data, answer => {
    if (!answer) return
    items.value = answer.results.map(i => {
        return {...i, changed: false, loading: false}
    })
    tableItemCount.value = answer.count
    shownPage.value = answer.page
}, {flush: 'sync'})

const deleteConfirmDialog = ref(false)

const hasChanges = computed(() => items.value.some(i => i.changed))
const changedCount = computed(() => items.value.filter(i => i.changed).length)

/** a row with an unsaved edit gets a coloured edge on phones, where the Save button is not in view */
function rowProps({item}: { item: EditorIngredient }) {
    return {class: mobile.value && item.changed ? 'ingredient-row--changed' : ''}
}

// the table scrolls sideways on a phone: the side with more columns fades out (header included), the way every sideways row does
const tableCard = ref<{$el: HTMLElement} | null>(null)
const tableScroller = ref<HTMLElement | null>(null)
const {canScrollLeft, canScrollRight} = useHorizontalScrollCue(tableScroller)

onMounted(() => {
    tableScroller.value = tableCard.value?.$el.querySelector<HTMLElement>('.v-table__wrapper') ?? null
    getAndLoadParameters()
})

/**
 * update all changed ingredients
 */
function updateAllIngredients() {
    let promises = [] as Promise<any>[]
    items.value.forEach((item) => {
        if (item.changed) {
            promises.push(updateIngredient(item))
        }
    })
}

/**
 * update a single ingredient in the database
 * @param ingredient
 */
function updateIngredient(ingredient: EditorIngredient) {
    ingredient.loading = true
    return api().apiIngredientUpdate({id: ingredient.id!, ingredient: ingredient}).then(r => {

        items.value = items.value.map(i => i.id == ingredient.id ? {...r, changed: false, loading: false} : i)
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    }).finally(() => {
        // a row that could not be saved stays marked as changed, so it can be saved again
        ingredient.loading = false
    })
}

/**
 * delete the given ingredient form the database and local client data
 * @param ingredient
 */
function deleteIngredient(ingredient: EditorIngredient) {
    ingredient.loading = true
    api().apiIngredientDestroy({id: ingredient.id!}).then(r => {
        const rest = items.value.filter(i => i.id != ingredient.id)
        // the row is no longer listed when another food or page was chosen meanwhile: that count is not this one
        if (rest.length === items.value.length) return
        items.value = rest
        tableItemCount.value -= 1
        // the last row of the page is gone but later pages have more; past the last page the table steps back by itself
        if (!rest.length && tableItemCount.value > 0 && shownPage.value <= Math.ceil(tableItemCount.value / tablePageSize.value)) {
            goToPage(shownPage.value)
        }
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
    }).finally(() => {
        ingredient.loading = false
    })
}

/**
 * use URL parameters to retrieve associated food or unit, after that load table data
 */
function getAndLoadParameters() {
    let promises: Promise<any>[] = []
    filtersLoading.value = true

    if (params.food_id && !Number.isNaN(params.food_id)) {
        promises.push(api().apiFoodRetrieve({id: Number(params.food_id)}).then(r => {
            selectedFood.value = r
        }))
    }

    if (params.unit_id && !Number.isNaN(params.unit_id)) {
        promises.push(api().apiUnitRetrieve({id: Number(params.unit_id)}).then(r => {
            selectedUnit.value = r
        }))
    }

    Promise.allSettled(promises).then(() => {
        filtersLoading.value = false
        if (params.food_id || params.unit_id) {
            refreshPage()
        }
    })
}

/**
 * manually trigger item load
 */
function onTablePageSize(size: number) {
    tablePageSize.value = size
    loadItems({page: 1, itemsPerPage: size})
}

/** the food or unit changed: its list starts at the first page */
function refreshPage() {
    goToPage(1)
}

/** a new page number makes the table ask for it (update:options); the page already shown has to be loaded from here */
function goToPage(page: number) {
    if (tablePage.value === page) {
        loadItems({page, itemsPerPage: tablePageSize.value})
    } else {
        tablePage.value = page
    }
}

/**
 * load items from server
 * @param page
 * @param itemsPerPage
 * @param search
 * @param sortBy
 * @param groupBy
 */
function loadItems({page, itemsPerPage}: VDataTableUpdateOptions) {
    tablePage.value = page
    // never load unfiltered, only load if at least one filter is set
    if (!selectedFood.value && !selectedUnit.value) {
        ingredientRead.abort()
        items.value = []
        shownPage.value = page
        return
    }

    let requestParameters: ApiIngredientListRequest = {page: page, pageSize: itemsPerPage}
    if (selectedFood.value) {
        requestParameters.food = selectedFood.value.id!
    }

    if (selectedUnit.value) {
        requestParameters.unit = selectedUnit.value.id!
    }

    ingredientRead.run(requestParameters)
}

/**
 * delete the food or unit chosen in one of the two pickers, which is then no longer chosen
 */
function deleteSelected(selected: Ref<null | Food | Unit>, destroy: (id: number) => Promise<unknown>) {
    if (selected.value) {
        filtersLoading.value = true
        destroy(selected.value.id!).then(() => {
            selected.value = null
            refreshPage()
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
        }).finally(() => {
            filtersLoading.value = false
        })
    }
}

async function confirmDeleteFood() {
    if (await askDelete(t('Food'), selectedFood.value?.name)) deleteSelected(selectedFood, id => api().apiFoodDestroy({id}))
}

async function confirmDeleteUnit() {
    if (await askDelete(t('Unit'), selectedUnit.value?.name)) deleteSelected(selectedUnit, id => api().apiUnitDestroy({id}))
}

async function confirmDeleteIngredient(ingredient: EditorIngredient) {
    const usedIn = ingredient.usedInRecipes?.map(r => r.name).join(', ')
    const note = await shoppingNote('Ingredient', ingredient.id!, t)
    if (await askDelete(usedIn || t('Ingredient'), ingredientToString(ingredient), note)) deleteIngredient(ingredient)
}

</script>

<style scoped>
/* the clipped side fades out: the mask only hides, it paints no colour, so it follows any theme. The fades are shared (Tandoor.vue) */
.table-fade--right :deep(.v-table__wrapper) {
    mask-image: var(--side-fade-right);
}

.table-fade--left :deep(.v-table__wrapper) {
    mask-image: var(--side-fade-left);
}

.table-fade--left.table-fade--right :deep(.v-table__wrapper) {
    mask-image: var(--side-fade-both);
}

.note-input :deep(input) {
    text-overflow: ellipsis;
}

:deep(.ingredient-row--changed td:first-child) {
    box-shadow: inset 3px 0 0 rgb(var(--v-theme-primary));
}
</style>