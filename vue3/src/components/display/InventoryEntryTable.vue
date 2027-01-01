<template>
    <div>
        <v-progress-linear v-if="loading" indeterminate color="primary" class="mb-2"></v-progress-linear>

        <!-- a pantry that could not be read is not an empty one -->
        <request-state v-if="listRead.state === 'error'" :request="listRead" :empty="!items.length"></request-state>

        <state-block v-else-if="!loading && items.length === 0" state="empty" data-test="pantry-empty"
                     :message="isFiltered ? t('PantryNoMatches') : t('NoPantryEntries')"
                     :hint="isFiltered && unstockedMatches ? t('PantryFoodsNotStocked', {count: unstockedMatches}) : ''"></state-block>

        <template v-for="group in groups" :key="group.key">
            <div v-if="group.items.length" class="mb-6">
                <div class="text-label-medium text-uppercase text-medium-emphasis px-1 mb-1">{{ group.title }}</div>

                <!-- desktop -->
                <v-table v-if="!mobile" density="comfortable">
                    <thead>
                        <tr>
                            <th v-if="selectMode"></th>
                            <sortable-header :label="t('Food')" :active="sortField === 'name'" :descending="sortDescending" @sort="onSortSelect('name')"></sortable-header>
                            <sortable-header :label="t('Amount')" :active="sortField === 'amount'" :descending="sortDescending" @sort="onSortSelect('amount')"></sortable-header>
                            <sortable-header :label="t('InventoryLocation')" :active="sortField === 'location'" :descending="sortDescending" @sort="onSortSelect('location')"></sortable-header>
                            <sortable-header :label="t('Expires')" :active="sortField === 'expires'" :descending="sortDescending" @sort="onSortSelect('expires')"></sortable-header>
                            <th class="text-end">{{ t('Actions') }}</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="item in group.items" :key="item.id">
                            <td v-if="selectMode">
                                <v-checkbox-btn :data-test="`select-lot-${item.id}`" :aria-label="item.food.name" :model-value="isSelected(item)"
                                                @update:model-value="toggleSelected(item, $event)"></v-checkbox-btn>
                            </td>
                            <td>{{ item.food.name }}</td>
                            <td>{{ amountWithUnit(item) }}</td>
                            <td>
                                {{ item.inventoryLocation.name }}
                                <v-icon v-if="item.inventoryLocation.isFreezer" icon="fa-solid fa-snowflake" size="x-small" class="ms-1"></v-icon>
                                <span v-if="item.subLocation" class="text-body-medium text-disabled">· {{ item.subLocation }}</span>
                            </td>
                            <td>
                                <expiry-chip v-if="effectiveExpires(item)" :expires="effectiveExpires(item)" :now="now"></expiry-chip>
                                <span v-else class="text-disabled">—</span>
                                <v-chip v-if="item.openedAt" size="x-small" variant="tonal" color="warning" class="ms-1" closable
                                        :data-test="`opened-chip-${item.id}`" @click:close="unopenLot(item)">
                                    {{ t('Opened') }} {{ expiryDateLabel(item.openedAt) }}
                                </v-chip>
                            </td>
                            <td class="text-end">
                                <v-btn-group divided border density="comfortable">
                                    <v-btn icon="$shopping" :title="t('AddToShopping')" :data-test="`shop-lot-${item.id}`" @click="addToShopping(item)"></v-btn>
                                    <v-btn icon="fa-solid fa-clock-rotate-left" :title="t('History')" @click="openLog(item)"></v-btn>
                                    <v-btn icon="fa-solid fa-lock-open" :title="openTitle(item)" :data-test="`open-lot-${item.id}`" @click="openLot(item)"
                                           :class="{'open-lot-btn--inactive': !canOpen(item)}"></v-btn>
                                    <v-btn icon="$edit" :title="t('Edit')" :data-test="`edit-lot-${item.id}`" @click="openBooking(item)"></v-btn>
                                </v-btn-group>
                            </td>
                        </tr>
                    </tbody>
                </v-table>

                <!-- mobile -->
                <v-list v-else density="comfortable">
                    <v-list-item v-for="item in group.items" :key="item.id">
                        <template #prepend v-if="selectMode">
                            <v-checkbox-btn :data-test="`select-lot-${item.id}`" :aria-label="item.food.name" :model-value="isSelected(item)"
                                            @update:model-value="toggleSelected(item, $event)"></v-checkbox-btn>
                        </template>
                        <lot-summary :item="item" :now="now" unopenable @unopen="unopenLot(item)"></lot-summary>
                        <template #append>
                            <v-btn icon="$menu" variant="text" size="small" :aria-label="t('Actions')" :title="t('Actions')">
                                <v-icon icon="$menu"></v-icon>
                                <v-menu activator="parent">
                                    <v-list density="compact">
                                        <v-list-item :title="t('AddToShopping')" prepend-icon="$shopping" :data-test="`shop-lot-${item.id}`" @click="addToShopping(item)"></v-list-item>
                                        <v-list-item :title="t('History')" prepend-icon="fa-solid fa-clock-rotate-left" @click="openLog(item)"></v-list-item>
                                        <v-list-item :title="openTitle(item)" prepend-icon="fa-solid fa-lock-open" :data-test="`open-lot-${item.id}`"
                                                     :class="{'open-lot-btn--inactive': !canOpen(item)}" @click="openLot(item)"></v-list-item>
                                        <v-list-item :title="t('Edit')" prepend-icon="$edit" @click="openBooking(item)"></v-list-item>
                                    </v-list>
                                </v-menu>
                            </v-btn>
                        </template>
                    </v-list-item>
                </v-list>
            </div>
        </template>

        <inventory-entry-log-dialog v-model="entryLogDialog" :inventory-entry="entryLogEntry ?? undefined"></inventory-entry-log-dialog>
        <pantry-booking-dialog v-model="bookingDialog" :booking-mode="bookingMode" :inventory-entry-id="bookingEntry?.id" @update="load"></pantry-booking-dialog>
    </div>
</template>

<script setup lang="ts">
import StateBlock from "@/components/common/StateBlock.vue";
import LotSummary from "@/components/display/LotSummary.vue"
import ExpiryChip from '@/components/display/ExpiryChip.vue'
import RequestState from '@/components/common/RequestState.vue'
import {useApiRequest} from '@/composables/useApiRequest'
import {apiErrorInfo} from '@/utils/apiError'

import {ApiInventoryEntryListRequest, Food, InventoryEntry, InventoryLocation} from "@/openapi";
import {api} from "@/api/client";
import {computed, onMounted, PropType, ref, watch} from "vue";
import {useDisplay} from "vuetify";
import {useI18n} from "vue-i18n";
import InventoryEntryLogDialog from "@/components/dialogs/InventoryEntryLogDialog.vue";
import SortableHeader from "@/components/common/SortableHeader.vue";
import {nextSort} from "@/utils/sort";
import PantryBookingDialog from "@/components/dialogs/PantryBookingDialog.vue";
import {amountWithUnit, expiryColor,expiryDateLabel, expiryStatus, inventoryListParams, pantryGroup, type PantrySortKey, effectiveExpires} from "@/utils/pantry_utils.ts";
import {ErrorMessageType, MessageType, StructuredMessage, useMessageStore} from "@/stores/MessageStore.ts";
import {useShoppingActions} from "@/composables/useShoppingActions";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";

const {t} = useI18n()
const {mobile} = useDisplay()

const props = defineProps({
    food: {type: Object as PropType<Food | null>, required: false},
    inventoryLocation: {type: Object as PropType<InventoryLocation | null>, required: false},
    query: {type: String, required: false},
    filters: {type: Object as PropType<Partial<ApiInventoryEntryListRequest>>, required: false},
    selectMode: {type: Boolean, default: false},
    selected: {type: Array as PropType<InventoryEntry[]>, default: () => []},
})

const emit = defineEmits<{
    'update:selected': [lots: InventoryEntry[]]
}>()

const isSelected = (item: InventoryEntry) => props.selected.some(s => s.id === item.id)

function toggleSelected(item: InventoryEntry, checked: boolean | null) {
    const others = props.selected.filter(s => s.id !== item.id)
    emit('update:selected', checked ? [...others, item] : others)
}

/** ticks this page's lots, keeping what was ticked on other pages */
function selectAll() {
    emit('update:selected', [...props.selected.filter(s => !items.value.some(i => i.id === s.id)), ...items.value])
}

/** the page shown and how many lots there are in all; the host draws the paging bar from them */
const page = defineModel<number>('page', {default: 1})
const itemCount = defineModel<number>('itemCount', {default: 0})
/** how many lots a page holds; the host's choice, and a different size starts again at the first page */
const pageSize = defineModel<number>('pageSize', {default: 10})

const now = new Date()

const listRead = useApiRequest(async (_signal, parameters: ApiInventoryEntryListRequest) => {
    const answer = await api().apiInventoryEntryList(parameters)
    return {lots: answer.results ?? [], count: answer.count, unstocked: answer.results?.length ? 0 : await countUnstockedMatches(parameters.query)}
})
const items = computed<InventoryEntry[]>(() => listRead.data?.lots ?? [])
const loading = computed(() => listRead.state === 'loading')

const entryLogDialog = ref(false)
const entryLogEntry = ref<InventoryEntry | null>(null)
const bookingDialog = ref(false)
const bookingMode = ref('edit')
const bookingEntry = ref<InventoryEntry | null>(null)

const byExpiry = (a: InventoryEntry, b: InventoryEntry) =>
    (a.expires ? a.expires.getTime() : Infinity) - (b.expires ? b.expires.getTime() : Infinity)
const byName = (a: InventoryEntry, b: InventoryEntry) => a.food.name.localeCompare(b.food.name)
const byAmount = (a: InventoryEntry, b: InventoryEntry) => (a.amount ?? 0) - (b.amount ?? 0)
const byLocation = (a: InventoryEntry, b: InventoryEntry) => a.inventoryLocation.name.localeCompare(b.inventoryLocation.name)

/** #12: the pantry table had no user-controllable sort — each group used a fixed comparator
 * (expires for Expired/Expiring, name for In Stock). Picking a field overrides ALL groups
 * uniformly; leaving nothing picked (the common case) keeps each group's original default sort
 * exactly as before, so the initial view is unchanged. The column titles pick the field; the sort
 * is a model so the page can share it with the phone control in the toolbar (it works alone too). */
const sortField = defineModel<PantrySortKey | null>('sortField', {default: null})
const sortDescending = defineModel<boolean>('sortDescending', {default: false})

function comparatorFor(key: PantrySortKey): (a: InventoryEntry, b: InventoryEntry) => number {
    switch (key) {
        case 'name': return byName
        case 'amount': return byAmount
        case 'location': return byLocation
        case 'expires': return byExpiry
    }
}

function onSortSelect(key: PantrySortKey) {
    const next = nextSort({field: sortField.value, descending: sortDescending.value}, key)
    sortField.value = next.field as PantrySortKey | null
    sortDescending.value = next.descending
}

function sortGroup(entries: InventoryEntry[], fallback: (a: InventoryEntry, b: InventoryEntry) => number): InventoryEntry[] {
    const cmp = sortField.value ? comparatorFor(sortField.value) : fallback
    const sorted = [...entries].sort(cmp)
    return sortField.value && sortDescending.value ? sorted.reverse() : sorted
}

const groups = computed(() => [
    {
        key: 'expired',
        title: t('Expired'),
        items: sortGroup(items.value.filter(i => pantryGroup(effectiveExpires(i), now) === 'expired'), byExpiry),
    },
    {
        key: 'expiring',
        title: t('ExpiringSoon'),
        items: sortGroup(items.value.filter(i => pantryGroup(effectiveExpires(i), now) === 'expiring'), byExpiry),
    },
    {
        key: 'instock',
        title: t('InStock'),
        items: sortGroup(items.value.filter(i => pantryGroup(effectiveExpires(i), now) === 'instock'), byName),
    },
])

/** "Open" only applies to a food that has an opened shelf life configured — otherwise the concept
 * doesn't mean anything for it (e.g. non-perishables with no opened-vs-sealed distinction). The
 * button stays visible but disabled in both cases below (never hidden/removed) so the row's action
 * icons never shift position or count depending on the food — a disabled control with an
 * explanatory tooltip is a continuous, expected UI state; an invisible gap in a button group reads
 * as a rendering glitch. */
function canOpen(item: InventoryEntry): boolean {
    return !item.openedAt && item.food.shelfLifeDaysOpened != null
}

/** Tooltip/label text explaining the Open button's current state — always says something, even
 * when disabled, rather than leaving the user to guess why it doesn't respond. */
function openTitle(item: InventoryEntry): string {
    if (item.openedAt) return t('Opened')
    if (item.food.shelfLifeDaysOpened == null) return t('OpenNotApplicable')
    return t('Open')
}


/** One-click add of a lot's food to the shopping list — never a duplicate if it is already there. */
function addToShopping(item: InventoryEntry) {
    useShoppingActions().addToShoppingIfNotListed({id: item.food.id!, name: item.food.name}).then(added => {
        useMessageStore().addMessage(added ? MessageType.SUCCESS : MessageType.INFO,
            t(added ? 'Added_To_Shopping_List' : 'AlreadyOnShoppingList', {name: item.food.name}), 4000)
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    })
}

function openLog(item: InventoryEntry) {
    entryLogEntry.value = item
    entryLogDialog.value = true
}

/** Mark a lot opened — starts (or, if the lot is still frozen, records but doesn't yet apply) the
 * Opened shelf-life clock. Surfaces the result via a toast rather than a pre-commit preview
 * dialog, since the suggested date can only be computed server-side (it depends on the food's
 * three shelf-life fields and the lot's current freezer status) — same "never silent" spirit as
 * the move-triggered recompute, just after the fact instead of before.
 *
 * The message is keyed directly off the lot's actual freezer status, not `r.expires` truthiness —
 * the Open action is only ever reachable (see canOpen) for a food with an opened shelf life
 * configured, so a non-frozen lot always gets a real recomputed date; freezer status is the only
 * remaining reason the clock wouldn't start yet. */
/** The Open action stays visually muted (v-btn--disabled/v-list-item--disabled classes) but is
 * never natively `:disabled` — a native-disabled control can't receive any click/tap event at
 * all, on desktop or mobile, so a native `title` tooltip (hover-only, invisible on touch) was the
 * only explanation reachable. Tapping/clicking a non-actionable lot now shows the same
 * explanation as an info toast instead of calling the API — works identically on touch and mouse. */
function openLot(item: InventoryEntry) {
    if (!canOpen(item)) {
        useMessageStore().addMessage(MessageType.INFO, openTitle(item), 4000)
        return
    }
    api().apiInventoryEntryOpenCreate({id: item.id!}).then(r => {
        Object.assign(item, r)
        const text = item.inventoryLocation.isFreezer ? t('OpenedStillFrozen') : t('OpenedExpiryUpdated', {date: expiryDateLabel(r.expires!)})
        useMessageStore().addMessage(MessageType.SUCCESS, {title: t('Opened'), text} as StructuredMessage, 4000)
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    })
}

/** Undo: clear opened_at. The lot's expiry reverts to whatever the sealed-state formula gives it
 * for its current location — no hidden "original date" snapshot to restore. */
function unopenLot(item: InventoryEntry) {
    api().apiInventoryEntryOpenDestroy({id: item.id!}).then(r => {
        Object.assign(item, r)
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    })
}

// #2: Remove/Move/Edit collapsed into a single Edit mode (tabbed Amount/Location) on the shared
// PantryBookingDialog.
function openBooking(item: InventoryEntry) {
    bookingEntry.value = item
    bookingMode.value = 'edit'
    bookingDialog.value = true
}

const unstockedMatches = computed(() => listRead.data?.unstocked ?? 0)
const isFiltered = computed(() => !!props.query?.trim() || Object.keys(props.filters ?? {}).length > 0 || !!props.food || !!props.inventoryLocation)

/** After an empty search, count the foods that match the text but have no stock — so a correct "nothing here" doesn't read as a broken search. */
async function countUnstockedMatches(text: string | undefined): Promise<number> {
    const query = text?.trim()
    if (!query) return 0
    try {
        return (await api().apiFoodList({query, pageSize: 1})).count ?? 0
    } catch {
        // only a hint — the empty message stands without it
        return 0
    }
}

function load() {
    const parameters: ApiInventoryEntryListRequest = {
        ...inventoryListParams({food: props.food, inventoryLocation: props.inventoryLocation, query: props.query, filters: props.filters}),
        page: page.value,
        pageSize: pageSize.value,
        pantryOrdering: sortField.value ? `${sortDescending.value ? '-' : ''}${sortField.value}` : 'default',
    }
    listRead.run(parameters)
}

watch(() => listRead.data, answer => {
    if (answer) itemCount.value = answer.count
})
// a 404 is not reported by the request itself
watch(() => listRead.error, err => {
    if (apiErrorInfo(err).status !== 404) return
    // the last lot of the last page was used up or moved: that page is gone
    if (page.value > 1) page.value -= 1
    else useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
})

// a different list or order starts at its first page
watch(() => JSON.stringify([props.food?.id, props.inventoryLocation?.id, props.query, props.filters, sortField.value, sortDescending.value, pageSize.value]), () => {
    if (page.value === 1) load()
    else page.value = 1
})
watch(page, () => load())
onMounted(() => load())

defineExpose({load, selectAll})
</script>

<style scoped>
/* Visual-only "muted" look for the Open action when it doesn't apply — deliberately NOT
   Vuetify's own v-btn--disabled/v-list-item--disabled classes, both of which bake in
   `pointer-events: none`. That's exactly what native `:disabled` did: it blocks ALL real
   pointer/touch interaction, not just Playwright's synthetic actionability check (confirmed live
   — a raw dispatchEvent()-based click bypasses hit-testing and gives a false pass; a real
   click/tap does not). The whole point of this control is that it stays genuinely tappable so its
   explanation is reachable — see openLot(). */
.open-lot-btn--inactive {
    opacity: 0.26;
}
</style>
