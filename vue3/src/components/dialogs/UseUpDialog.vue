<template>
    <dialog-shell v-model="showDialog" :dirty="showDialog && changedCount > 0" :fullscreen="mobile" max-width="700px" :title="title" icon="$pantry">
        <!-- a recipe-scoped open has no "recently cooked" section, so no period to choose -->
        <lookback-period-select v-if="!scoped" class="mb-3" :model-value="days" :options="options" @update:model-value="onPeriodChange"></lookback-period-select>
        <state-block v-if="loading" state="loading"></state-block>
        <request-state v-else-if="pantryRead.state === 'error'" :request="pantryRead"></request-state>
        <state-block v-else-if="rows.length === 0" state="empty" :message="scoped ? $t('NoRecipePantryItems') : $t('NoPantryEntries')"></state-block>
        <template v-else>
            <closable-help-alert :title="$t('UseUp')" :text="$t('UseUpHelp')"></closable-help-alert>

            <template v-for="section in sections" :key="section.key">
                <div v-if="section.header" class="text-label-medium text-uppercase text-medium-emphasis mt-1 mb-1">{{ section.header }}</div>
                <v-btn v-if="section.expandable" variant="text" size="small" prepend-icon="fa-solid fa-boxes-stacked"
                       class="mb-2" @click="showAll = true">
                    {{ $t('ShowWholePantry', {count: section.expandable}) }}
                </v-btn>
                <v-card v-for="row in section.rows" :key="row.key ?? `${row.food.id}-${row.unit?.id ?? 'none'}`" border class="mb-2" data-test="useup-row">
                    <v-card-text class="useup-grid">
                        <div class="overflow-hidden">
                            <!-- several on-hand foods can satisfy this one recipe ingredient (e.g. many
                                 substitutable rums) - a picker beats a row per bottle, which stops
                                 scaling past a handful (D-substitute-select). -->
                            <v-autocomplete v-if="row.substituteOptions" data-test="substitute-picker"
                                             :model-value="row.food.id"
                                             :items="row.substituteOptions.map(o => ({title: o.food.name, value: o.food.id}))"
                                             @update:model-value="(id: number) => selectSubstitute(row, id)"
                                             density="compact" hide-details variant="plain" class="font-weight-medium substitute-picker"
                                             :menu-props="{maxHeight: 300, scrim: false}"></v-autocomplete>
                            <div v-else class="font-weight-medium text-truncate">{{ row.food.name }}</div>
                            <div class="text-body-small text-medium-emphasis">
                                {{ $t('InStock') }}: {{ row.original }} {{ row.unit?.name || '' }}
                                <span v-if="rowChanged(row)" class="text-warning">
                                    → {{ row.amount }} {{ (row.newUnit ?? row.unit)?.name || '' }}
                                </span>
                            </div>
                            <!-- the automatic add-back made visible, and overridable per food -->
                            <v-chip v-if="row.amount === 0 && goesBackOnList(row.food.id!)" data-test="useup-shopping-chip" size="x-small" label class="mt-1"
                                    prepend-icon="$shopping" :variant="skipShopping.has(row.food.id!) ? 'outlined' : 'tonal'"
                                    :color="skipShopping.has(row.food.id!) ? undefined : 'success'" @click="toggleShopping(row.food.id!)">
                                {{ $t(skipShopping.has(row.food.id!) ? 'NotAddedToList' : 'AddsToShoppingList') }}
                            </v-chip>
                            <div v-if="row.substituteFor" class="text-body-small text-info text-truncate">
                                {{ $t('UsedAsSubstituteFor', {food: row.substituteFor}) }}
                            </div>
                        </div>
                        <!-- re-declared rows are a new measurement in a new unit — the old
                             unit's count is not a meaningful bound (1 gallon -> 16 cups) -->
                        <v-number-input v-model="row.amount" :precision="2" :min="0" :max="row.newUnit ? undefined : row.original"
                                        control-variant="stacked" hide-details density="compact"></v-number-input>
                        <model-select :label="$t('Unit')" :placeholder="row.unit?.name || undefined" v-model="row.newUnit"
                                      model="Unit" hide-details density="compact" inline></model-select>
                        <v-btn icon="fa-solid fa-minus" variant="text" size="small" data-test="consumed-btn"
                               :color="row.amount === 0 && row.original !== 0 ? 'warning' : undefined"
                               :title="$t('Consumed')" :aria-label="$t('Consumed')"
                               @click="toggleConsumed(row)"></v-btn>
                        <v-btn icon="$shopping" variant="text" size="small" data-test="useup-add-shopping"
                               :title="$t('AddToShopping')" :aria-label="$t('AddToShopping')"
                               @click="addRowToShopping(row)"></v-btn>
                    </v-card-text>
                </v-card>
                <!-- the rest of the pantry is read a page at a time -->
                <pagination-bar v-if="(section.key === 'all' || (section.key === 'rest' && showAll)) && restCount > restPageSize" :pinned="false" :page="restPage"
                                :items-length="restCount" :items-per-page="restPageSize" @update:page="loadRestPage"></pagination-bar>
            </template>
        </template>
        <action-confirm-dialog ref="confirmDialog"></action-confirm-dialog>

        <template #actions>
            <v-btn color="success" variant="flat" :loading="saving" :disabled="changedCount === 0" @click="confirm">
                {{ $t('Save') }} ({{ changedCount }})
            </v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">
import StateBlock from "@/components/common/StateBlock.vue";
import RequestState from "@/components/common/RequestState.vue";
import {useApiRequest} from "@/composables/useApiRequest";

import {computed, ref, watch} from "vue";
import {useDisplay} from "vuetify";
import {useI18n} from "vue-i18n";
import {ApiApi, type FoodSimple, type InventoryEntryGroup, type Unit, type UnitSimple} from "@/openapi";
import {api} from "@/api/client";
import PaginationBar from "@/components/common/PaginationBar.vue";
import {usePageSize} from "@/composables/usePageSize";
import {fetchAllPages} from "@/utils/paging_utils";
import ActionConfirmDialog from "@/components/dialogs/ActionConfirmDialog.vue";
import DialogShell from '@/components/dialogs/DialogShell.vue'
import LookbackPeriodSelect from "@/components/inputs/LookbackPeriodSelect.vue";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import ClosableHelpAlert from "@/components/display/ClosableHelpAlert.vue";
import {
    distinctRecentRecipes,
    groupUseUpBySubstituteSlot,
    groupUseUpRowsByRecipe,
    recipeFoodIds,
    SubstituteSlotInfo,
    useUpItemsFromRows,
} from "@/utils/pantry_utils.ts";
import {useLookbackPeriod} from "@/composables/useLookbackPeriod.ts";
import {useShoppingActions} from "@/composables/useShoppingActions.ts";
import {ErrorMessageType, MessageType, useMessageStore} from "@/stores/MessageStore.ts";

interface SubstituteOption {
    food: FoodSimple
    unit: UnitSimple | null
    amount: number
    original: number
}

interface Row {
    key?: string  // stable identity for v-for when the picked food can change (substituteOptions)
    food: FoodSimple
    unit: UnitSimple | null
    newUnit: Unit | null
    amount: number
    original: number
    recipe?: string  // the recently-cooked recipe this row is grouped under
    page?: number  // the page of the rest of the pantry this row was read on (rows of the recent recipes have none)
    substituteFor?: string  // the recipe food this row is standing in for, when it isn't itself wanted
    substituteOptions?: SubstituteOption[]  // present when >1 on-hand food could fill this slot - render a picker
}

/** How many recent recipes to seed the "Recently cooked" section from (DEC-7). */
const RECENT_RECIPE_LIMIT = 10
/** Cook-log entries to read per open: enough that repeats of one recipe cannot crowd out ten distinct ones. */
const COOK_LOG_PAGE_SIZE = 100

const {t} = useI18n()
const {mobile} = useDisplay()
const {addToShoppingIfNotListed} = useShoppingActions()
const emit = defineEmits(['used'])

const showDialog = ref(false)
const saving = ref(false)
const rows = ref<Row[]>([])
const title = ref('')
const showAll = ref(false)
const scoped = ref(false)  // recipe-scoped open — changes the empty-state message
// the rest of the pantry (what the recently cooked recipes do not use) is read a page at a time; these are the foods left out of it, the page
// shown, how many groups it has in all, and how many it shows per page
const restExcludedFoodIds = ref<number[]>([])
const restPage = ref(1)
const restCount = ref(0)
const restPageSize = usePageSize('useUp')
const {days, options, since, changePeriod} = useLookbackPeriod('useUp')
const confirmDialog = ref<InstanceType<typeof ActionConfirmDialog> | null>(null)

function rowChanged(row: Row): boolean {
    return row.amount !== row.original || row.newUnit != null
}

const changedCount = computed(() => rows.value.filter(rowChanged).length)

// foods the user switched the automatic "back on the shopping list" off for (this open only)
const skipShopping = ref(new Set<number>())

/**
 * DEC-8: a food goes back on the list only when ALL its rows end at zero — zeroing the gallon row
 * while cups remain must not re-list the food.
 */
function goesBackOnList(foodId: number): boolean {
    const foodRows = rows.value.filter(r => r.food.id === foodId)
    return foodRows.some(r => r.amount !== r.original) && foodRows.every(r => r.amount === 0)
}

function toggleShopping(foodId: number) {
    if (skipShopping.value.has(foodId)) skipShopping.value.delete(foodId)
    else skipShopping.value.add(foodId)
}

/** Add a row's food to the shopping list right now — for what is nearly gone but not yet zeroed. */
async function addRowToShopping(row: Row) {
    try {
        const added = await addToShoppingIfNotListed({id: row.food.id!, name: row.food.name})
        useMessageStore().addMessage(added ? MessageType.SUCCESS : MessageType.INFO,
            t(added ? 'Added_To_Shopping_List' : 'AlreadyOnShoppingList', {name: row.food.name}), 3000)
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    }
}

// recipe names (most-recent first) that seeded groups this open; drives the section order
const recipeOrder = ref<string[]>([])

/**
 * Ordered render sections: one section per recently-cooked recipe (its on-hand ingredients under the
 * recipe name), then the rest of the pantry — shown inline when there are no recents (the graceful
 * floor), or behind a "Show whole pantry" expander when recents exist.
 */
const sections = computed(() => {
    const out: Array<{key: string, header: string, rows: Row[], expandable: number}> = []
    for (const recipe of recipeOrder.value) {
        const groupRows = rows.value.filter(r => r.recipe === recipe)
        if (groupRows.length) out.push({key: `recipe:${recipe}`, header: recipe, rows: groupRows, expandable: 0})
    }
    const other = rows.value.filter(r => !r.recipe && (r.page == null || r.page === restPage.value))
    if (other.length) {
        if (!recipeOrder.value.length) {
            out.push({key: 'all', header: '', rows: other, expandable: 0})
        } else {
            out.push({
                key: 'rest',
                header: '',
                rows: showAll.value ? other : [],
                expandable: showAll.value ? 0 : restCount.value,
            })
        }
    }
    return out
})

/** One-tap "all gone" (M4): zero the row; tapping again restores the untouched amount. */
function toggleConsumed(row: Row) {
    row.amount = row.amount === 0 && row.original !== 0 ? row.original : 0
}

/**
 * Open the dialog. With `opts.foodIds` (recipe view, FR-I5) rows are scoped to that recipe's
 * on-hand foods. Otherwise (pantry page) the recently-cooked foods are seeded first from the
 * CookLog and labelled with the recipe that used them (DEC-7/G4), with the rest of the pantry
 * behind an expander. One row per (food, unit) — never summing across units (DEC-2).
 */
async function open(opts?: {foodIds?: number[], title?: string}) {
    showDialog.value = true
    startOver()
    scoped.value = opts?.foodIds != null
    title.value = opts?.title ?? t('UseUp')
    await pantryRead.run(opts?.foodIds)
}

/** what an open or a new period reads: the rows, and how the rest of the pantry is paged */
interface Pantry {
    rows: Row[]
    recipeOrder: string[]
    excludedFoodIds: number[]
    restCount: number
}

// a read that a newer one has replaced writes nothing: only the newest answer is shown
const pantryRead = useApiRequest(async (_signal, foodIds: number[] | undefined): Promise<Pantry> => {
    const client = api()
    return foodIds ? await readRecipeFoods(client, foodIds) : await readPantry(client)
}, {keep: 'clear'})
const loading = computed(() => pantryRead.state === 'loading')

watch(() => pantryRead.data, pantry => {
    if (!pantry) return
    recipeOrder.value = pantry.recipeOrder
    restExcludedFoodIds.value = pantry.excludedFoodIds
    restCount.value = pantry.restCount
    restPage.value = 1
    rows.value = pantry.rows
}, {flush: 'sync'})

// a later page draws no failure of its own, so one that is gone is reported too
const restRead = useApiRequest(async (_signal, page: number) => ({page, answer: await readRestPage(api(), restExcludedFoodIds.value, page)}), {report404: true})

watch(() => restRead.data, read => {
    if (!read) return
    restCount.value = read.answer.count
    restPage.value = read.page
    rows.value.push(...read.answer.rows)
}, {flush: 'sync'})

/** the foods of one recipe and what can stand in for them, all of them */
async function readRecipeFoods(client: ApiApi, foodIds: number[]): Promise<Pantry> {
    const substituteInfo = await resolveSubstituteInfo(client, foodIds)
    const acceptableFoodIds = new Set(foodIds)
    for (const info of substituteInfo.values()) for (const id of info.subIds) acceptableFoodIds.add(id)
    const grouped = await loadAllGroups(client, {foodIds: [...acceptableFoodIds]})
    return {
        rows: groupUseUpBySubstituteSlot(grouped.map(toUseUpGroup), foodIds, substituteInfo).map(g => ({...g, newUnit: null})),
        recipeOrder: [], excludedFoodIds: [], restCount: 0,
    }
}

/** A group the server returns, as the row Use up works on: the food's whole amount in that unit, which an untouched row leaves as it is. */
function toUseUpGroup(g: InventoryEntryGroup) {
    return {food: g.food, unit: g.unit ?? null, amount: Number(g.amount), original: Number(g.amount)}
}

/** Every group of the given foods, however many pages that takes: a recipe's rows must not stop at the first page. */
function loadAllGroups(api: ApiApi, params: {foodIds: number[]}): Promise<InventoryEntryGroup[]> {
    return fetchAllPages((page, pageSize) => api.apiInventoryEntryGroupedList({...params, page, pageSize}))
}

function resetRest() {
    restExcludedFoodIds.value = []
    restPage.value = 1
    restCount.value = 0
}

/**
 * The recently cooked recipes' foods come in one read, with their groups under the recipe; the rest of the pantry (every other food) is read a
 * page at a time, the first page now.
 */
async function readPantry(api: ApiApi): Promise<Pantry> {
    const orderedRecipes = await recentRecipes(api)
    const recentFoodIds = [...new Set(orderedRecipes.flatMap(r => r.foodIds))]
    const recentGroups = recentFoodIds.length ? await loadAllGroups(api, {foodIds: recentFoodIds}) : []
    const {groups} = groupUseUpRowsByRecipe(recentGroups.map(toUseUpGroup), orderedRecipes)
    const recentRows: Row[] = groups.flatMap(g => g.rows.map(gr => ({...gr, newUnit: null, recipe: g.recipe})))
    const rest = await readRestPage(api, recentFoodIds, 1)
    return {rows: [...recentRows, ...rest.rows], recipeOrder: groups.map(g => g.recipe), excludedFoodIds: recentFoodIds, restCount: rest.count}
}

async function readRestPage(api: ApiApi, excludedFoodIds: number[], page: number): Promise<{rows: Row[], count: number}> {
    const response = await api.apiInventoryEntryGroupedList({
        excludeFoodIds: excludedFoodIds.length ? excludedFoodIds : undefined,
        page,
        pageSize: restPageSize.value,
    })
    return {rows: (response.results ?? []).map(g => ({...toUseUpGroup(g), newUnit: null, page})), count: response.count ?? 0}
}

/** Show another page of the rest of the pantry. A page seen before is not read again, so what was typed on it is still there. */
async function loadRestPage(page: number) {
    if (rows.value.some(r => !r.recipe && r.page === page)) {
        restRead.abort()
        restPage.value = page
        return
    }
    await restRead.run(page)
}

/** An empty list with nothing expanded or switched off: what a new open and a new period start from. */
function startOver() {
    // a page still on its way belongs to the list before
    restRead.abort()
    rows.value = []
    resetRest()
    showAll.value = false
    skipShopping.value.clear()
}

async function reloadPantry() {
    startOver()
    await pantryRead.run(undefined)
}

function onPeriodChange(newDays: number) {
    return changePeriod(newDays, {
        t,
        hasEdits: () => !loading.value && changedCount.value > 0,
        confirm: question => confirmDialog.value!.open(question),
        reload: reloadPantry,
    })
}

/**
 * Look up each wanted food's `availableSubstitutes` (household/on-hand scoped server-side). That
 * field is detail-only (empty on list responses), hence one apiFoodRetrieve per wanted food
 * rather than a single list call - bounded by the recipe's ingredient count, run in parallel, and
 * best-effort: a failed lookup just means that food falls back to exact-match only, never blocks
 * the dialog opening.
 */
async function resolveSubstituteInfo(api: ApiApi, wantedIds: number[]): Promise<Map<number, SubstituteSlotInfo>> {
    const substituteInfo = new Map<number, SubstituteSlotInfo>()
    const wantedFoods = await Promise.all(wantedIds.map(id => api.apiFoodRetrieve({id}).catch(() => null)))
    for (const food of wantedFoods) {
        if (!food?.id) continue
        const subIds = new Set<number>()
        for (const sub of food.availableSubstitutes ?? []) {
            if (sub.id != null) subIds.add(sub.id)
        }
        substituteInfo.set(food.id, {name: food.name ?? '', subIds})
    }
    return substituteInfo
}

/** Switch a substitute-picker row to a different on-hand option (D-substitute-select). */
function selectSubstitute(row: Row, foodId: number | null) {
    const option = row.substituteOptions?.find(o => o.food.id === foodId)
    if (!option) return
    row.food = option.food
    row.unit = option.unit
    row.original = option.original
    row.amount = option.original
    row.newUnit = null
}

/** Recently-cooked recipes (most-recent first) with their food ids, from the CookLog (best-effort). */
async function recentRecipes(api: ApiApi): Promise<Array<{name: string, foodIds: number[]}>> {
    try {
        const cooks = await api.apiCookLogList({ordering: '-created_at', pageSize: COOK_LOG_PAGE_SIZE, createdAfter: since()})
        const recipes = distinctRecentRecipes(cooks.results ?? [], RECENT_RECIPE_LIMIT)
        return await Promise.all(recipes.map(async r => {
            try {
                const full = await api.apiRecipeRetrieve({id: r.id})
                return {name: r.name, foodIds: recipeFoodIds(full)}
            } catch {
                return {name: r.name, foodIds: []}
            }
        }))
    } catch (err) {
        // Recents is an enhancement — degrade to the plain whole-pantry list, but leave a trace so
        // a persistently-broken CookLog fetch is debuggable rather than silently invisible.
        console.warn('Use-up: could not load recent cooks; showing the whole pantry.', err)
        return []
    }
}

async function confirm() {
    saving.value = true
    const items = useUpItemsFromRows(rows.value)
    try {
        await api().apiInventoryEntryDrawDownCreate({drawDown: {items}})
        // DEC-8 (see goesBackOnList), once per food, unless the user switched it off on the row's chip.
        // Add-back failures must NOT look like a failed save: the draw-down is already committed, and
        // a retry would double-decrement — so they get their own catch and a targeted warning instead.
        const foods = new Map<number, string>(rows.value.map(r => [r.food.id!, r.food.name]))
        const addBackFailures: string[] = []
        for (const [id, name] of foods) {
            if (goesBackOnList(id) && !skipShopping.value.has(id)) {
                try {
                    await addToShoppingIfNotListed({id, name})
                } catch {
                    addBackFailures.push(name)
                }
            }
        }
        useMessageStore().addMessage(MessageType.SUCCESS, t('UsedUpN', {count: items.length}), 3000)
        if (addBackFailures.length) {
            useMessageStore().addMessage(MessageType.WARNING, t('CouldNotAddToShopping', {foods: addBackFailures.join(', ')}), 6000)
        }
        emit('used')
        showDialog.value = false
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    } finally {
        saving.value = false
    }
}

defineExpose({open})
</script>

<style scoped>
/* D4: fixed columns so steppers, unit pickers, and consumed buttons form clean vertical lines. */
.useup-grid {
    display: grid;
    grid-template-columns: 1fr 130px 190px 40px 40px;
    gap: 12px;
    align-items: center;
}

@media (max-width: 600px) {
    /* name gets the full first line; stepper | unit | consumed | add-to-shopping share the second */
    .useup-grid {
        grid-template-columns: 1fr 1fr 36px 36px;
        gap: 8px;
    }

    .useup-grid > :first-child {
        grid-column: 1 / -1;
    }
}
</style>
