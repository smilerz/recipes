<template>
    <page-header :title="$t('InventoryBooking')" icon="fa-solid fa-boxes-stacked">
        <template #toolbar>
            <tab-strip v-model="tab">
                <v-tab value="book" data-test="tab-book">{{ $t('InventoryBooking') }}</v-tab>
                <v-tab value="stock" data-test="tab-stock">{{ $t('Stock') }}</v-tab>
                <v-tab value="history" data-test="tab-history">{{ $t('History') }}</v-tab>
            </tab-strip>
        </template>
    </page-header>
    <v-container>
        <v-row justify="center" class="mb-0">
            <v-col cols="12" v-bind="pageSpan" class="pb-0">
                <closable-help-alert :title="$t('Help')" :text="$t('InventoryBookingHelp')"></closable-help-alert>
            </v-col>
        </v-row>
        <!-- the sections stay rendered, so what was typed into the form is still there on the way back from the stock -->
        <v-row v-show="tab === 'book'" justify="center" data-test="section-book">
            <v-col cols="12" v-bind="pageSpan">
                <v-card :loading="formLoading">
                    <v-card-text>
                        <v-form>
                            <v-btn-toggle v-model="bookingMode" class="mb-5" border divided>
                                <v-btn value="add" prepend-icon="$create">{{ $t('Add') }}</v-btn>
                                <v-btn value="edit" prepend-icon="$edit">{{ $t('Edit') }}</v-btn>
                            </v-btn-toggle>

                            <inventory-entry-form-fields :form="form" :booking-mode="bookingMode">
                                <template #after-identity>
                                    <v-card variant="outlined" class="mb-4" v-if="inventoryEntry">
                                        <v-card-text class="d-flex align-start ga-2">
                                            <lot-summary class="flex-grow-1" :item="inventoryEntry"></lot-summary>
                                            <v-btn density="compact" icon="fa-solid fa-clock-rotate-left" variant="plain" :aria-label="$t('History')" :title="$t('History')"
                                                   @click="entryLogDialog = true; entryLogEntry = inventoryEntry"></v-btn>
                                        </v-card-text>
                                    </v-card>
                                </template>
                            </inventory-entry-form-fields>
                        </v-form>
                    </v-card-text>
                </v-card>
            </v-col>
        </v-row>

        <v-row v-show="tab === 'stock'" justify="center" data-test="section-stock">
            <v-col cols="12" v-bind="pageSpan">
                <v-card :loading="tableLoading">
                    <v-card-text>
                        <v-data-table-server
                            return-object
                            hover
                            class="clickable-rows"
                            @update:options="loadItems"
                            @click:row="(_event: MouseEvent, {item}: {item: InventoryEntry}) => selectRowForEdit(item)"
                            :items="items"
                            :items-length="itemCount"
                            :loading="tableLoading"
                            :headers="tableHeaders"
                            :page="page"
                            :items-per-page="pageSize"
                            disable-sort
                        >
                            <template #item.code="{item}">
                                #{{ item.code }}
                            </template>
                            <template #item.food="{item}">
                                <lot-summary class="py-2" :item="item"></lot-summary>
                            </template>
                            <template #item.expires="{item}">
                                <template v-if="item.expires ">
                                    <expiry-chip :expires="item.expires"></expiry-chip>
                                </template>
                            </template>
                            <template #item.inventoryLocation="{ item }">
                                {{ item.inventoryLocation.name }}
                                <span class="text-body-medium text-disabled">
                                    <br/>
                                {{ item.subLocation }}
                                </span>
                            </template>
                            <template #item.action="{item}">
                                <v-btn-group divided border density="comfortable">
                                      <v-btn :aria-label="$t('History')" :title="$t('History')"  icon="fa-solid fa-clock-rotate-left" data-test="stock-history-btn" @click.stop="entryLogDialog = true; entryLogEntry = item"></v-btn>
                                <v-btn :aria-label="$t('Edit')" :title="$t('Edit')"  icon="$edit" data-test="stock-edit-btn"
                                       @click.stop="selectRowForEdit(item)"></v-btn>
                                </v-btn-group>

                            </template>
                            <!-- the paging is the page's footer (below), not the table's -->
                            <template #bottom></template>
                        </v-data-table-server>
                    </v-card-text>
                </v-card>
            </v-col>
        </v-row>

        <v-row v-show="tab === 'history'" data-test="section-history">
            <v-col>
                <inventory-entry-log-table :update-trigger="logUpdateTrigger"></inventory-entry-log-table>
            </v-col>
        </v-row>
    </v-container>

    <dialog-actions v-if="tab === 'book'" tone="background" page>
        <v-btn color="warning" prepend-icon="$reset" @click="resetFormAndReload()">{{ $t('Reset') }}</v-btn>
        <v-btn color="success" prepend-icon="$save" :disabled="formLoading" :loading="formLoading" @click="save()">{{ $t('Save') }}</v-btn>
    </dialog-actions>
    <pagination-bar v-if="tab === 'stock'" :page="page" :items-length="itemCount" :items-per-page="pageSize" :page-size="pageSize"
                    @update:page="loadItems({page: $event, itemsPerPage: pageSize})" @update:page-size="loadItems({page: 1, itemsPerPage: $event})"></pagination-bar>

    <inventory-entry-log-dialog v-model="entryLogDialog" :inventory-entry="entryLogEntry ?? undefined"></inventory-entry-log-dialog>

    <!-- the choice after saving has to be made: there is no close button, and a click outside does not close it -->
    <dialog-shell v-model="bookingConfirmDialog" dismiss="none" max-width="400" persistent hide-close :title="$t('Saved')" icon="$save">
        <inventory-entry-confirm-step :form="form"></inventory-entry-confirm-step>
        <template #actions-start>
            <v-btn color="primary" prepend-icon="$pantry" :to="{name: 'PantryPage'}">{{ $t('Pantry') }}</v-btn>
        </template>
        <template #actions>
            <v-btn color="warning" prepend-icon="$close" @click="bookingConfirmDialog = false; resetFormAndReload()">{{ $t('Close') }}</v-btn>
            <v-btn color="success" prepend-icon="$copy" @click="form.copyConfirmEntry">{{ $t('Copy') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">
import {useTabScroll} from '@/composables/useTabScroll'
import {providePageSpan} from '@/composables/usePageSpan'
import TabStrip from "@/components/common/TabStrip.vue"
import LotSummary from "@/components/display/LotSummary.vue"
import ExpiryChip from '@/components/display/ExpiryChip.vue'
import {usePageSize} from "@/composables/usePageSize"
import PaginationBar from '@/components/common/PaginationBar.vue'
import PageHeader from '@/components/common/PageHeader.vue'

import ClosableHelpAlert from "@/components/display/ClosableHelpAlert.vue";
import {onMounted, ref, watch} from "vue";
import {ApiApi, ApiInventoryEntryListRequest, InventoryEntry} from "@/openapi";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore.ts";
import {useI18n} from "vue-i18n";
import {useRoute} from "vue-router";
import {VDataTableUpdateOptions} from "@/vuetify.ts";
import {DateTime} from "luxon";
import InventoryEntryFormFields from "@/components/inputs/InventoryEntryFormFields.vue";
import InventoryEntryConfirmStep from "@/components/inputs/InventoryEntryConfirmStep.vue";
import InventoryEntryLogDialog from "@/components/dialogs/InventoryEntryLogDialog.vue";
import DialogShell from "@/components/dialogs/DialogShell.vue";
import DialogActions from "@/components/dialogs/DialogActions.vue";
import {useRouteQuery} from "@vueuse/router";
import {toNumberArray} from "@/utils/utils.ts";
import InventoryEntryLogTable from "@/components/tables/InventoryEntryLogTable.vue";
import {useInventoryEntryForm} from "@/composables/useInventoryEntryForm.ts";

const {t} = useI18n()
const route = useRoute()

onMounted(() => {
    const foodId = Number(route.query.food_id)
    if (foodId && !Number.isNaN(foodId)) {
        new ApiApi().apiFoodRetrieve({id: foodId}).then(r => {
            food.value = r
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        })
    }
})

/** which of the three sections is shown; in the address, so a link can open one */
// the content is a card in 8 of the 12 columns: the head and the footer are in the same ones
const pageSpan = providePageSpan({md: 8})
const tab = useRouteQuery<'book' | 'stock' | 'history'>('tab', 'book')
useTabScroll(tab)

// form
const bookingMode = useRouteQuery<'add' | 'edit'>('bookingMode', 'add')
const bookingConfirmDialog = ref(false)

const form = useInventoryEntryForm(t, {
    onAdded: () => {
        bookingConfirmDialog.value = true
    },
    onEdited: (r) => {
        if (inventoryEntry.value) {
            Object.assign(inventoryEntry.value, r)
        }
        inventoryEntrySelected()
    },
    onSettled: () => {
        logUpdateTrigger.value = !logUpdateTrigger.value
    },
    onCopied: () => {
        bookingMode.value = 'add'
        bookingConfirmDialog.value = false
    },
})

const {
    formLoading, editTab, food, inventoryEntry, inventoryLocation, subLocation, code, amount, unit, expires,
    entryOriginalAmount, entryOriginalUnit, amountChanged, commonUnits,
    bookingConfirmEntry, selectedCopyOptions,
    loadCommonUnits, addInventory, editInventory, inventoryEntrySelected, resetForm, copyConfirmEntry,
} = form

// table
const tableLoading = ref(false)

const items = ref([] as InventoryEntry[])
const itemCount = ref(0)
const page = ref(1)
const pageSize = usePageSize('InventoryBooking')

// general
const entryLogDialog = ref(false)
const entryLogEntry = ref<InventoryEntry | null>(null)

const inventoryEntryId = useRouteQuery('inventoryEntryId')

const logUpdateTrigger = ref(false)

const tableHeaders = ref([
    // {title: t('Code'), key: 'code'},
    {title: t('Food'), key: 'food'},
    // {title: t('Expires'), key: 'expires',},
    // {title: t('InventoryLocation'), key: 'inventoryLocation',},
    {title: 'Actions', key: 'action', align: 'end' as const},
])

watch([() => food.value, () => inventoryLocation.value], () => {
    loadItems({page: 1, itemsPerPage: pageSize.value})
})

onMounted(() => {
    if (inventoryEntryId.value) {
        let api = new ApiApi()
        api.apiInventoryEntryRetrieve({id: Number(inventoryEntryId.value)}).then(r => {
            inventoryEntry.value = r
            inventoryEntryId.value = undefined
            inventoryEntrySelected()
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
            inventoryEntryId.value = undefined
            bookingMode.value = 'add'
        })
    }

    loadCommonUnits()
})

/**
 * save form depending on selected booking mode
 */
function save() {
    if (formLoading.value) return
    if (bookingMode.value == 'add') {
        addInventory()
    } else if (bookingMode.value == 'edit') {
        editEntry()
    }
}

/** Thin wrapper kept only so existing tests can call `editEntry()` by name — the actual PATCH
 * logic lives in useInventoryEntryForm.ts's editInventory(). */
function editEntry() {
    editInventory()
}

/**
 * reset form to default values and reload the Current Stock table
 */
function resetFormAndReload(resetFood: boolean = true, resetInventoryLocation: boolean = true) {
    resetForm(resetFood, resetInventoryLocation)
    loadItems({page: 1, itemsPerPage: pageSize.value})
}

/**
 * #13/#2: clicking anywhere on a Current Stock row (not just its action buttons) starts an Edit
 * on that entry — the most common single-row action, and now the only booking mode besides Add.
 */
function selectRowForEdit(item: InventoryEntry) {
    tab.value = 'book'
    bookingMode.value = 'edit'
    inventoryEntry.value = item
    inventoryEntrySelected()
}

/**
 * load inventory data based on current props
 */
function loadItems(options: VDataTableUpdateOptions) {
    let api = new ApiApi()

    let parameters = {} as ApiInventoryEntryListRequest

    if (food.value) {
        parameters.foodId = food.value.id!
    }
    if (inventoryLocation.value) {
        parameters.inventoryLocationId = inventoryLocation.value.id!
    }

    tableLoading.value = true

    page.value = options.page
    if (options.itemsPerPage != null) {
        pageSize.value = options.itemsPerPage
    }

    parameters.page = page.value
    parameters.pageSize = pageSize.value

    api.apiInventoryEntryList(parameters).then((r: any) => {
        items.value = r.results
        itemCount.value = r.count
    }).catch((err: any) => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }).finally(() => {
        tableLoading.value = false
    })
}

</script>

<style scoped>
.clickable-rows :deep(tbody tr) {
    cursor: pointer;
}
</style>