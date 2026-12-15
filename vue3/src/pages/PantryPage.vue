<template>
    <!-- the head: the title and its actions (the selection bar replaces them in select mode) and the filter bar, in one bar that follows the
         scroll. The filter drawer cannot sit inside it, so it is rendered into the target below. -->
    <page-header :title="$t('Pantry')" icon="$pantry" :sub-title="mobile ? undefined : $t('PantryHelp')">
        <template #header v-if="selectMode">
            <selection-bar :selected-count="selected.length" :actions="batchActions"
                           @close="exitSelectMode" @select-all="selectAll" @select-none="selected = []"></selection-bar>
        </template>
        <!-- Desktop: the tasks are in the title row. On a phone they overflow it (collapsing the title), so they move to one compact row
             below; only the menu of related pages stays at the top right. -->
        <template #actions v-if="!noHousehold">
            <template v-if="!mobile">
                <v-btn v-for="a in headerActions" :key="a.key" :prepend-icon="a.icon" variant="tonal" class="me-2" :data-test="`header-action-${a.key}`"
                       @click="a.action()">
                    {{ $t(a.labelKey) }}
                </v-btn>
            </template>
            <v-btn icon variant="plain" size="small" :aria-label="$t('More')" :title="$t('More')" data-test="pantry-more">
                <v-icon icon="$menu"></v-icon>
                <v-menu activator="parent">
                    <v-list density="compact">
                        <v-list-item v-for="link in relatedPages" :key="link.title" :prepend-icon="link.icon" :title="$t(link.title)" :to="link.to"></v-list-item>
                    </v-list>
                </v-menu>
            </v-btn>
            <v-btn icon="$create" color="success" size="small" :aria-label="$t('Add')" :title="$t('Add')" data-test="pantry-new" @click="addDialog = true"></v-btn>
        </template>
        <template #extra v-if="mobile && !noHousehold">
            <v-card-text class="pt-0">
                <div class="d-flex flex-nowrap ga-2 mb-2" data-test="pantry-header-actions">
                    <v-btn v-for="a in headerActions" :key="a.key" :prepend-icon="a.icon" variant="tonal" size="small" :data-test="`header-action-${a.key}`"
                           @click="a.action()">
                        {{ $t(a.labelKey) }}
                    </v-btn>
                </div>
            </v-card-text>
        </template>
        <template #toolbar v-if="!noHousehold">
            <pantry-filter-bar drawer-target="#pantry-drawer" :select-mode="selectMode" v-model:inventory-location="inventoryLocation" v-model:sort-field="sortField"
                               v-model:sort-descending="sortDescending" @update="onFilterUpdate" @toggle-select="toggleSelectMode"
                               @add="onAdd"></pantry-filter-bar>
        </template>
    </page-header>
    <!-- nothing in the pantry works without a household: the way to set one up is all there is -->
    <v-container v-if="noHousehold">
        <state-block state="empty" icon="$pantry" :message="$t('PantryNeedsHousehold')" :hint="isSpaceOwner ? '' : $t('PantryAskOwner')" data-test="pantry-needs-household">
            <v-btn v-if="isSpaceOwner" color="primary" data-test="pantry-setup-household" @click="router.push({name: 'HouseholdPage'})">{{ $t('SetUpHousehold') }}</v-btn>
        </state-block>
    </v-container>
    <v-container v-else>
        <div id="pantry-drawer"></div>

        <v-card class="mb-4">
            <v-card-text>
                <inventory-entry-table ref="entryTable" class="mt-2" :inventory-location="inventoryLocation" :query="query" :filters="filters"
                                       :select-mode="selectMode" v-model:selected="selected" v-model:sort-field="sortField"
                                       v-model:sort-descending="sortDescending" v-model:page="page" v-model:item-count="itemCount"></inventory-entry-table>
            </v-card-text>
        </v-card>

        <action-confirm-dialog ref="deleteDialog"></action-confirm-dialog>
        <pantry-batch-dialog v-model="batchDialog" :mode="batchMode" :lots="selected" v-model:excluded="excluded" @confirm="onBatchConfirm"></pantry-batch-dialog>
        <pantry-booking-dialog v-model="addDialog" booking-mode="add" @update="entryTable?.load()"></pantry-booking-dialog>

        <stock-up-dialog ref="stockUpDialog" @stocked="entryTable?.load()"></stock-up-dialog>
        <use-up-dialog ref="useUpDialog" @used="entryTable?.load()"></use-up-dialog>
        <inventory-quick-add-dialog ref="quickAddDialog"></inventory-quick-add-dialog>
    </v-container>

    <!-- outside the page column, like the head, so it spans the screen -->
    <pagination-bar v-if="!noHousehold" v-model:page="page" :items-length="itemCount" :items-per-page="pageSize"></pagination-bar>
</template>

<script setup lang="ts">

import PaginationBar from '@/components/common/PaginationBar.vue'
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";
import InventoryEntryTable from "@/components/display/InventoryEntryTable.vue";
import PantryFilterBar from "@/components/display/PantryFilterBar.vue";
import PageHeader from "@/components/common/PageHeader.vue";
import StockUpDialog from "@/components/dialogs/StockUpDialog.vue";
import UseUpDialog from "@/components/dialogs/UseUpDialog.vue";
import InventoryQuickAddDialog from "@/components/dialogs/InventoryQuickAddDialog.vue";
import PantryBatchDialog from "@/components/dialogs/PantryBatchDialog.vue";
import ActionConfirmDialog from '@/components/dialogs/ActionConfirmDialog.vue'
import PantryBookingDialog from "@/components/dialogs/PantryBookingDialog.vue";
import SelectionBar from "@/components/common/SelectionBar.vue";
import {computed, ref, watch} from "vue";
import {useRouter} from "vue-router";
import StateBlock from "@/components/common/StateBlock.vue";
import {useDisplay} from "vuetify";
import {useI18n} from "vue-i18n";
import {ApiApi, ApiInventoryEntryListRequest, Food, InventoryEntry, InventoryLocation} from "@/openapi";
import type {RouteLocationRaw} from "vue-router";
import {ErrorMessageType, MessageType, useMessageStore} from "@/stores/MessageStore";
import {useInventoryActions} from "@/composables/useInventoryActions";
import {usePantryBatchActions} from "@/composables/usePantryBatchActions";
import {lotDetail} from '@/utils/pantry_utils'
import type {PantrySortKey} from "@/utils/pantry_utils";

const {mobile} = useDisplay()
const {t} = useI18n()
const food = ref<Food | undefined>(undefined)
const inventoryLocation = ref<InventoryLocation | undefined>(undefined)
const sortField = ref<PantrySortKey | null>(null)
const sortDescending = ref(false)
const query = ref('')
const filters = ref<Partial<ApiInventoryEntryListRequest>>({})
const page = ref(1)
const itemCount = ref(0)
const pageSize = useUserPreferenceStore().deviceSettings.general_tableItemsPerPage
const entryTable = ref<InstanceType<typeof InventoryEntryTable> | null>(null)
const stockUpDialog = ref<InstanceType<typeof StockUpDialog> | null>(null)
const useUpDialog = ref<InstanceType<typeof UseUpDialog> | null>(null)
const quickAddDialog = ref<InstanceType<typeof InventoryQuickAddDialog> | null>(null)

function onFilterUpdate(value: {query: string, filters: Partial<ApiInventoryEntryListRequest>}) {
    query.value = value.query
    filters.value = value.filters
}

// The Food chosen in the drawer is also what "Add" quick-adds, so keep the full Food (shelf lives and all).
watch(() => filters.value.foodId, id => {
    if (!id) {
        food.value = undefined
        return
    }
    new ApiApi().apiFoodRetrieve({id}).then(r => {
        food.value = r
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    })
})

// Select mode: a selection of lots acted on together (the same toolbar toggle -> selection bar pattern as the model lists).
const selectMode = ref(false)
const selected = ref<InventoryEntry[]>([])
const batchDialog = ref(false)
const excluded = ref<number[]>([])
const batchMode = ref<'location' | 'expires'>('location')

function toggleSelectMode() {
    selectMode.value = !selectMode.value
    selected.value = []
}

function exitSelectMode() {
    selectMode.value = false
    selected.value = []
}

function selectAll() {
    entryTable.value?.selectAll()
}

function openBatchDialog(mode: 'location' | 'expires') {
    batchMode.value = mode
    excluded.value = []
    batchDialog.value = true
}

/** Report a batch outcome — a warning (not a success) as soon as any lot failed — then clear the ticks and refresh. */
function finishBatch(done: number, failed: number, successText: string) {
    useMessageStore().addMessage(failed ? MessageType.WARNING : MessageType.SUCCESS,
        failed ? t('PantryBatchPartial', {updated: done, failed}) : successText, 4000)
    selected.value = []
    entryTable.value?.load()
}

async function batchAddToShopping() {
    const {added, alreadyListed, failed} = await usePantryBatchActions().addFoodsToShopping(selected.value)
    finishBatch(added + alreadyListed, failed, t('PantryBatchShopping', {added, listed: alreadyListed}))
}

const deleteDialog = ref<InstanceType<typeof ActionConfirmDialog> | null>(null)

/** Delete the selected lots, after a list of them in which any can be unticked to keep it. */
async function batchDelete() {
    const lots = selected.value
    const confirmed = await deleteDialog.value?.open({
        title: t('Delete'), message: t('PantryDeleteConfirm'), selectable: true, confirmLabel: t('Delete'), confirmColor: 'error',
        entries: lots.map(lot => ({id: lot.id!, text: lot.food.name, subtext: lotDetail(lot)})),
    })
    if (!confirmed) return
    const ticked = deleteDialog.value!.selectedEntryIds
    const {deleted, failed} = await usePantryBatchActions().deleteLots(lots.filter(lot => ticked.includes(lot.id!)))
    finishBatch(deleted, failed, t('PantryBatchDeleted', {count: deleted}))
}

async function onBatchConfirm(value: InventoryLocation | Date | null) {
    batchDialog.value = false
    const batch = usePantryBatchActions()
    const lots = selected.value.filter(lot => !excluded.value.includes(lot.id!))
    const {updated, failed} = batchMode.value === 'location'
        ? await batch.moveLots(lots, value as InventoryLocation)
        : await batch.setLotsExpiry(lots, value as Date | null)
    finishBatch(updated, failed, t('PantryBatchUpdated', {count: updated}))
}

const batchActions = computed(() => [
    {key: 'shopping', labelKey: 'AddToShopping', icon: '$shopping', run: batchAddToShopping},
    {key: 'move', labelKey: 'Move', icon: 'fa-solid fa-location-dot', run: () => openBatchDialog('location')},
    {key: 'expiry', labelKey: 'Expires', icon: 'fa-solid fa-calendar-day', run: () => openBatchDialog('expires')},
    {key: 'delete', labelKey: 'Delete', icon: '$delete', danger: true, run: batchDelete},
].map(a => ({...a, disabled: !selected.value.length})))

const addDialog = ref(false)

const router = useRouter()
/** only the space owner can create a household: the server refuses anyone else */
const isSpaceOwner = computed(() => useUserPreferenceStore().isSpaceOwner)
/** the user's household is known and there is none: loading it is not the same as having none */
const noHousehold = computed(() => {
    const userSpace = useUserPreferenceStore().activeUserSpace
    return userSpace != null && userSpace.household == null
})

/** With a food filtered, Add is the quick add for it; otherwise the add dialog, which has its own food picker. */
function onAdd() {
    if (food.value) quickAdd()
    else addDialog.value = true
}

// #4: quick-add a lot for the food currently chosen in the Food filter, without leaving the page.
async function quickAdd() {
    if (!food.value || !quickAddDialog.value) return
    const {quickAddToInventory} = useInventoryActions()
    const added = await quickAddToInventory(
        {id: food.value.id!, name: food.value.name, shelfLifeDays: food.value.shelfLifeDays, shelfLifeDaysFrozen: food.value.shelfLifeDaysFrozen},
        quickAddDialog.value, t,
    )
    if (added) entryTable.value?.load()
}

// the tasks done on this page, and the pages related to the pantry
const headerActions = [
    {key: 'stock', labelKey: 'StockUp', icon: '$pantry', action: () => stockUpDialog.value?.open()},
    {key: 'use', labelKey: 'UseUp', icon: '$pantry', action: () => useUpDialog.value?.open()},
]
const relatedPages: {title: string, icon: string, to: RouteLocationRaw}[] = [
    {title: 'InventoryBooking', icon: 'fa-solid fa-boxes-stacked fa-fw', to: {name: 'InventoryBookingPage'}},
    {title: 'History', icon: 'fa-solid fa-clock-rotate-left fa-fw', to: {name: 'InventoryBookingPage', query: {tab: 'history'}}},
    {title: 'InventoryLocation', icon: 'fa-solid fa-warehouse fa-fw', to: {name: 'ModelListPage', params: {model: 'InventoryLocation'}}},
]

</script>

<style scoped>

</style>
