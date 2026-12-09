<template>
    <v-container>
        <page-header :title="$t('InventoryBooking')" icon="fa-solid fa-boxes-stacked" :show-back="false">
            <template #actions>
                <v-btn icon="$pantry" color="create" size="small" :to="{name: 'PantryPage'}"></v-btn>
            </template>
        </page-header>
        <closable-help-alert class="mb-2" :title="$t('Help')" :text="$t('InventoryBookingHelp')"></closable-help-alert>
        <v-row>
            <v-col cols="12" md="6">
                <v-card :loading="formLoading">
                    <v-card-title>
                        {{ $t('InventoryBooking') }}
                    </v-card-title>
                    <v-card-text>
                        <v-form>
                            <v-btn-toggle v-model="bookingMode" class="mb-5" border divided>
                                <v-btn value="add" prepend-icon="$create">{{ $t('Add') }}</v-btn>
                                <v-btn value="edit" prepend-icon="$edit">{{ $t('Edit') }}</v-btn>
                            </v-btn-toggle>

                            <inventory-entry-form-fields :form="form" :booking-mode="bookingMode">
                                <template #after-identity>
                                    <v-card variant="outlined" class="mb-4" v-if="inventoryEntry">
                                        <v-card-title>
                                            {{ ingredientToString({food: inventoryEntry.food, unit: inventoryEntry.unit, amount: inventoryEntry.amount} as Ingredient) }}
                                            <v-btn class="float-right" density="compact" icon="fa-solid fa-clock-rotate-left" variant="plain" @click="entryLogDialog = true; entryLogEntry = inventoryEntry"></v-btn>
                                        </v-card-title>
                                        <v-card-text>
                                            <v-chip size="small" label color="warning" class="me-2" prepend-icon="fa-solid fa-barcode">{{inventoryEntry.code}}</v-chip>
                                            <v-chip size="small" label color="info" class="me-2" :prepend-icon="TInventoryLocation.icon">{{inventoryEntry.inventoryLocation.name}}</v-chip>
                                            <v-chip size="small" label :color="(DateTime.fromJSDate(inventoryEntry.expires) < DateTime.now() ? 'error' : 'success')" v-if="inventoryEntry.expires">
                                                {{ DateTime.fromJSDate(inventoryEntry.expires).toLocaleString(DateTime.DATE_MED) }}
                                            </v-chip>
                                        </v-card-text>
                                    </v-card>
                                </template>
                            </inventory-entry-form-fields>
                        </v-form>
                    </v-card-text>
                    <v-card-actions>
                        <v-btn color="warning" prepend-icon="$reset" @click="resetFormAndReload()">{{ $t('Reset') }}</v-btn>
                        <v-btn color="create" prepend-icon="$save" :disabled="formLoading" :loading="formLoading" @click="save()">{{ $t('Save') }}</v-btn>
                    </v-card-actions>
                </v-card>
            </v-col>

            <v-col cols="12" md="6">
                <v-card :loading="tableLoading">
                    <v-card-title>
                        {{ $t('Stock') }}
                    </v-card-title>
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
                                {{ ingredientToString({food: item.food, unit: item.unit, amount: item.amount} as Ingredient) }} <br/>
                                <v-chip size="small" label color="warning" class="me-2" prepend-icon="fa-solid fa-barcode">{{item.code}}</v-chip>
                                    <v-chip size="small" label color="info" class="me-2" :prepend-icon="TInventoryLocation.icon">{{item.inventoryLocation.name}}</v-chip>
                                    <v-chip size="small" label :color="(DateTime.fromJSDate(item.expires) < DateTime.now() ? 'error' : 'success')" v-if="item.expires">
                                        {{ DateTime.fromJSDate(item.expires).toLocaleString(DateTime.DATE_MED) }}
                                    </v-chip>
                            </template>
                            <template #item.expires="{item}">
                                <template v-if="item.expires ">
                                    <v-chip size="small" label :color="(DateTime.fromJSDate(item.expires) < DateTime.now() ? 'error' : 'success')">
                                        {{ DateTime.fromJSDate(item.expires).toLocaleString(DateTime.DATE_MED) }}
                                    </v-chip>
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
                                      <v-btn  icon="fa-solid fa-clock-rotate-left" data-test="stock-history-btn" @click.stop="entryLogDialog = true; entryLogEntry = item"></v-btn>
                                <v-btn  icon="$edit" data-test="stock-edit-btn"
                                       @click.stop="bookingMode='edit'; inventoryEntry = item; inventoryEntrySelected()"></v-btn>
                                </v-btn-group>

                            </template>
                            <!-- the table pages itself in place with the shared bar (it is in a card, which does not pin it) -->
                            <template #bottom>
                                <pagination-bar :pinned="false" :page="page" :items-length="itemCount" :items-per-page="pageSize"
                                                @update:page="loadItems({page: $event, itemsPerPage: pageSize})"></pagination-bar>
                            </template>
                        </v-data-table-server>
                    </v-card-text>
                </v-card>
            </v-col>

        </v-row>

        <v-row>
            <v-col>
                <inventory-entry-log-table :update-trigger="logUpdateTrigger"></inventory-entry-log-table>
            </v-col>
        </v-row>
    </v-container>

    <inventory-entry-log-dialog v-model="entryLogDialog" :inventory-entry="entryLogEntry ?? undefined"></inventory-entry-log-dialog>

    <!-- the choice after saving has to be made: there is no close button, and a click outside does not close it -->
    <dialog-shell v-model="bookingConfirmDialog" max-width="400" persistent hide-close :title="$t('Saved')" icon="$save">
        <inventory-entry-confirm-step :form="form" @close="bookingConfirmDialog = false; resetFormAndReload()">
            <template #extra-actions>
                <v-btn color="primary" prepend-icon="$pantry" block :to="{name: 'PantryPage'}">{{ $t('Pantry') }}</v-btn>
            </template>
        </inventory-entry-confirm-step>
    </dialog-shell>
</template>

<script setup lang="ts">
import PaginationBar from '@/components/common/PaginationBar.vue'
import PageHeader from '@/components/common/PageHeader.vue'

import ClosableHelpAlert from "@/components/display/ClosableHelpAlert.vue";
import {onMounted, ref, watch} from "vue";
import {ApiApi, ApiInventoryEntryListRequest, Ingredient, InventoryEntry} from "@/openapi";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore.ts";
import {useI18n} from "vue-i18n";
import {useRoute} from "vue-router";
import {VDataTableUpdateOptions} from "@/vuetify.ts";
import {DateTime} from "luxon";
import {ingredientToString} from "@/utils/model_utils.ts";
import InventoryEntryFormFields from "@/components/inputs/InventoryEntryFormFields.vue";
import InventoryEntryConfirmStep from "@/components/inputs/InventoryEntryConfirmStep.vue";
import InventoryEntryLogDialog from "@/components/dialogs/InventoryEntryLogDialog.vue";
import DialogShell from "@/components/dialogs/DialogShell.vue";
import {useRouteQuery} from "@vueuse/router";
import {toNumberArray} from "@/utils/utils.ts";
import InventoryEntryLogTable from "@/components/tables/InventoryEntryLogTable.vue";
import {TInventoryLocation} from "@/types/Models.ts";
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
const pageSize = ref(10)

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
    loadItems({page: 1, itemsPerPage: 10})
})

onMounted(() => {
    if (inventoryEntryId.value) {
        let api = new ApiApi()
        api.apiInventoryEntryRetrieve({id: Number(inventoryEntryId.value)}).then(r => {
            inventoryEntry.value = r
            inventoryEntryId.value = undefined
            inventoryEntrySelected()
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
    loadItems({page: 1, itemsPerPage: 10})
}

/**
 * #13/#2: clicking anywhere on a Current Stock row (not just its action buttons) starts an Edit
 * on that entry — the most common single-row action, and now the only booking mode besides Add.
 */
function selectRowForEdit(item: InventoryEntry) {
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