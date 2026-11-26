<template>
    <!-- the sub-recipes of a dish (simple syrup in a daiquiri): make one, which plans it, or see where it is already planned -->
    <div v-if="rows.length" class="prep-section mb-3" data-test="prep-section">
        <div class="d-flex flex-wrap align-center mb-1">
            <span class="text-subtitle-2">{{ $t('PrepSection') }}</span>
            <prep-help></prep-help>
        </div>

        <div v-for="row in rows" :key="row.recipe.id!" class="mb-3" data-test="prep-row" :data-recipe-id="row.recipe.id">
            <div class="d-flex align-center">
                <span class="flex-grow-1">{{ row.stepNumber ? $t('StepRecipeRow', {n: row.stepNumber, name: row.recipe.name}) : row.recipe.name }}</span>
                <!-- the same button as on the shopping dialog. Once something is planned it is on and cannot be changed here: its entries are shown below -->
                <prep-toggle-button :model-value="row.entries.length > 0 || row.planned.length > 0" :kind="row.kind" :name="row.recipe.name" :disabled="row.planned.length > 0"
                                    @update:model-value="setMake(row.recipe.id!, $event)"></prep-toggle-button>
            </div>

            <div v-for="plan in row.planned" :key="plan.id!" class="d-flex align-center flex-wrap ps-3 text-body-2" data-test="prep-planned">
                <span class="flex-grow-1">
                    {{ shortDate(plan.fromDate) }} ·
                    <template v-if="pending[plan.id!]">{{ plan.servings }} → </template>{{ $t('ServingsCount', {n: totalServings(plan)}, totalServings(plan)) }}
                    <span v-if="plan.note" class="text-caption text-medium-emphasis">({{ plan.note }})</span>
                </span>
                <v-btn size="small" variant="text" class="text-none" data-test="prep-edit" @click="editingId = plan.id!">{{ $t('Edit') }}</v-btn>
                <v-btn size="small" variant="tonal" class="text-none" data-test="prep-add-servings" @click="addServings(plan.id!, row.defaultServings)">
                    {{ $t('AddServingsN', {n: row.defaultServings}, row.defaultServings) }}
                </v-btn>
                <v-btn v-if="pending[plan.id!]" icon="$close" size="x-small" variant="text" :aria-label="$t('Remove')" data-test="prep-undo-servings"
                       @click="delete pending[plan.id!]"></v-btn>
            </div>

            <div v-for="(entry, index) in row.entries" :key="index" class="ps-3 mt-n1" data-test="prep-new-entry">
                <!-- turned on from nothing: one line, with the fields behind Change. An extra entry beside planned ones needs its day, so shows them -->
                <div v-if="!row.planned.length" class="d-flex align-center text-caption text-medium-emphasis" data-test="prep-summary">
                    <span class="flex-grow-1">{{ shortDate(entry.date) }} · {{ $t('ServingsCount', {n: entry.servings}, entry.servings) }}</span>
                    <v-btn size="x-small" variant="text" class="text-none" data-test="prep-change" @click="toggleEditing(row.recipe.id!)">{{ $t('Change') }}</v-btn>
                </div>
                <div v-if="row.planned.length || editing[row.recipe.id!]" class="d-flex align-center mt-1" data-test="prep-edit-fields">
                    <v-date-input v-model="entry.date" :label="$t('Date')" prepend-icon="" prepend-inner-icon="$calendar" density="compact" hide-details class="me-2"></v-date-input>
                    <v-number-input v-model="entry.servings" :label="$t('Servings')" :min="0" :precision="2" control-variant="split" density="compact" hide-details
                                    class="prep-servings" @update:model-value="entry.auto = false"></v-number-input>
                    <v-btn v-if="row.planned.length || row.entries.length > 1" icon="$delete" size="small" variant="text" :aria-label="$t('Remove')" @click="row.entries.splice(index, 1)"></v-btn>
                </div>
            </div>

            <div v-if="row.planned.length" class="ps-3 mt-1">
                <v-btn size="small" variant="text" prepend-icon="$create" class="text-none" data-test="prep-add-entry" @click="addEntry(row.recipe.id!)">{{ $t('AddToPlan') }}</v-btn>
            </div>
        </div>

        <model-edit-dialog v-if="editingId" model="MealPlan" :item-id="editingId" :model-value="true" @update:model-value="onEditClosed"></model-edit-dialog>
    </div>
</template>

<script setup lang="ts">
import {computed, onMounted, PropType, ref, watch} from "vue";
import {DateTime} from "luxon";
import {VDateInput} from "vuetify/components";
import {ApiApi, MealPlan, MealType, Recipe, RecipeOverview} from "@/openapi";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import PrepToggleButton from "@/components/display/PrepToggleButton.vue";
import PrepHelp from "@/components/display/PrepHelp.vue";
import {appendDishToNote, prepNote, prepServings} from "@/utils/mealplan_prep";

// auto: the servings still follow the dish; set by hand they stay what was typed
type PrepEntry = { date: Date, servings: number, auto?: boolean }
type PrepRow = {
    recipe: Recipe,
    // a food made from it has a shopping line to go back to; a recipe a step embeds does not
    kind: 'food' | 'embedded',
    // the step that embeds it, so it says where it comes from like on the shopping dialog
    stepNumber?: number,
    stepScale: number,
    planned: MealPlan[],
    entries: PrepEntry[],
}

const props = defineProps({
    // the dish being planned
    recipe: {type: Object as PropType<RecipeOverview | null>, default: null},
    servings: {type: Number, default: 1},
    fromDate: {type: Date, required: true},
    // not needed to show the sub-recipes, only to create their entries, which happens after the dish (which requires one) is saved
    mealType: {type: Object as PropType<MealType | undefined>, default: undefined},
    dishName: {type: String, default: ''},
})

const state = ref<PrepRow[]>([])
const dishRecipeServings = ref<number | undefined>(undefined)
// servings to add to an already planned entry, by plan id; applied when the dish is saved
const pending = ref<Record<number, number>>({})
const editingId = ref<number | undefined>(undefined)
// the sub-recipes whose day and servings are open for changing, by id
const editing = ref<Record<number, boolean>>({})

const rows = computed(() => state.value.map(row => ({
    ...row,
    // one dish's worth of the sub-recipe, the same amount the shopping list uses for it
    defaultServings: prepServings({subServings: row.recipe.servings, dishServings: props.servings, dishRecipeServings: dishRecipeServings.value, stepScale: row.stepScale}),
})))

/** the sub-recipes being made: a Yes that is waiting to be saved, or an entry that is already planned */
const madeRecipeIds = computed(() => state.value.filter(row => row.entries.length > 0 || row.planned.length > 0).map(row => row.recipe.id!))

/** the sub-recipes that are already on the plan: their making is decided, so the Shopping tab shows them as planned */
const plannedRecipeIds = computed(() => state.value.filter(row => row.planned.length > 0).map(row => row.recipe.id!))

/** the servings of each prep entry still waiting to be created, by the sub-recipe's id: what the Shopping tab scales its ingredients to */
const pendingServings = computed(() => Object.fromEntries(
    state.value.filter(row => row.planned.length === 0 && row.entries.length > 0).map(row => [row.recipe.id!, row.entries[0].servings])) as Record<number, number>)

function shortDate(date: Date): string {
    return DateTime.fromJSDate(date).toFormat('ccc M/d')
}

/** the entries of a sub-recipe already on the plan, from today up to the day of the dish */
async function loadPlanned(api: ApiApi, recipeId: number): Promise<MealPlan[]> {
    const r = await api.apiMealPlanList({
        recipe: [String(recipeId)],
        fromDate: DateTime.now().toISODate()!,
        toDate: DateTime.fromJSDate(props.fromDate).toISODate()!,
        pageSize: 50,
    })
    return r.results ?? []
}

// what load() fetched, handed on so the Shopping tab does not fetch the dish and its sub-recipes again
const loaded = ref<{dish: Recipe, related: Recipe[]} | undefined>(undefined)

async function load() {
    state.value = []
    pending.value = {}
    editing.value = {}
    loaded.value = undefined
    if (!props.recipe?.id) return
    const api = new ApiApi()
    try {
        const [dish, related] = await Promise.all([api.apiRecipeRetrieve({id: props.recipe.id}), api.apiRecipeRelatedList({id: props.recipe.id})])
        dishRecipeServings.value = dish.servings
        const foodRecipeIds = new Set(dish.steps.flatMap(step => step.ingredients.map(i => i.food?.recipe?.id)).filter((id): id is number => id != undefined))
        // each sub-recipe and its plan lookup are independent: ask for all of them together
        const loadedRows = await Promise.all(related.map(async (rel): Promise<PrepRow> => {
            const [sub, planned] = await Promise.all([api.apiRecipeRetrieve({id: rel.id!}), loadPlanned(api, rel.id!)])
            const scales = dish.steps.filter(step => step.stepRecipe === sub.id).map(step => Number(step.stepRecipeScale ?? 1))
            return {
                recipe: sub,
                kind: foodRecipeIds.has(sub.id!) ? 'food' : 'embedded',
                stepNumber: foodRecipeIds.has(sub.id!) ? undefined : dish.steps.findIndex(step => step.stepRecipe === sub.id) + 1 || undefined,
                stepScale: scales.length ? scales.reduce((a, b) => a + b, 0) : 1,
                planned,
                entries: [],
            }
        }))
        state.value = loadedRows
        loaded.value = {dish, related: loadedRows.map(row => row.recipe)}
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }
}

// a prep entry follows the dish's servings until its servings are set by hand
watch(() => rows.value.map(row => row.defaultServings), () => {
    rows.value.forEach(row => row.entries.filter(entry => entry.auto).forEach(entry => entry.servings = row.defaultServings))
})

onMounted(load)
watch(() => props.recipe?.id, load)

function findRow(recipeId: number): PrepRow | undefined {
    return state.value.find(row => row.recipe.id === recipeId)
}

function newEntry(row: PrepRow): PrepEntry {
    const preview = rows.value.find(r => r.recipe.id === row.recipe.id)!
    return {date: new Date(props.fromDate), servings: preview.defaultServings, auto: true}
}

/** on plans one entry on the dish's day; off takes the entries back */
function setMake(recipeId: number, make: boolean) {
    const row = findRow(recipeId)
    if (!row) return
    row.entries = make ? [newEntry(row)] : []
    delete editing.value[recipeId]
}

function toggleEditing(recipeId: number) {
    editing.value[recipeId] = !editing.value[recipeId]
}

/** another entry, for when the planned one is on the wrong day */
function addEntry(recipeId: number) {
    const row = findRow(recipeId)
    if (row) row.entries.push(newEntry(row))
}

/** an entry's servings with whatever is waiting to be added on save */
function totalServings(plan: MealPlan): number {
    return plan.servings + (pending.value[plan.id!] ?? 0)
}

function addServings(planId: number, servings: number) {
    pending.value[planId] = (pending.value[planId] ?? 0) + servings
}

async function onEditClosed(open: boolean | undefined) {
    if (open) return
    editingId.value = undefined
    const api = new ApiApi()
    for (const row of state.value) {
        row.planned = await loadPlanned(api, row.recipe.id!)
    }
}

/**
 * make the choices real once the dish itself is saved: add the servings to planned entries and create the new ones
 * returns every entry it touched, so the caller can show them
 */
async function commit(): Promise<MealPlan[]> {
    const api = new ApiApi()
    const touched: MealPlan[] = []
    for (const row of state.value) {
        for (const plan of row.planned) {
            const extra = pending.value[plan.id!]
            if (!extra) continue
            touched.push(await api.apiMealPlanPartialUpdate({
                id: plan.id!,
                patchedMealPlan: {servings: plan.servings + extra, note: appendDishToNote(plan.note, props.dishName, props.fromDate)},
            }))
        }
        for (const entry of row.entries) {
            touched.push(await api.apiMealPlanCreate({
                mealPlan: {
                    recipe: row.recipe as unknown as RecipeOverview,
                    servings: entry.servings,
                    fromDate: entry.date,
                    toDate: entry.date,
                    mealType: props.mealType!,
                    note: prepNote(props.dishName, props.fromDate),
                    // never the server's silent add: the lines come from what is ticked on the Shopping tab
                    addshopping: false,
                },
            }))
        }
    }
    pending.value = {}
    await load()
    return touched
}

defineExpose({rows, loaded, madeRecipeIds, plannedRecipeIds, pendingServings, setMake, addEntry, addServings, commit})
</script>

<style scoped>
.prep-servings {
    max-width: 160px;
}
</style>
