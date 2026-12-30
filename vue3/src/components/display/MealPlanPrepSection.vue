<template>
    <!-- the sub-recipes of a dish (simple syrup in a daiquiri): make one, which plans it, or see where it is already planned -->
    <div v-if="rows.length" class="prep-section mb-3" data-test="prep-section">
        <!-- a section of its own: a header, with what is under it indented -->
        <div class="d-flex flex-wrap align-center mb-1">
            <span class="text-title-medium font-weight-bold" data-test="prep-heading">{{ $t('PrepSection') }}</span>
            <prep-help></prep-help>
        </div>

        <div v-for="row in rows" :key="row.recipe.id!" class="mb-3 ps-4" data-test="prep-row" :data-recipe-id="row.recipe.id">
            <div class="d-flex align-center">
                <span class="flex-grow-1">{{ row.stepNumber ? $t('StepRecipeRow', {n: row.stepNumber, name: row.recipe.name}) : row.recipe.name }}</span>
                <!-- the same button as on the shopping dialog. On, with a plan already there, it asks where this dish's servings go (see below) -->
                <prep-toggle-button :model-value="isOn(row)" :kind="row.kind" :name="row.recipe.name"
                                    @update:model-value="setMake(row.recipe.id!, $event)"></prep-toggle-button>
            </div>

            <div v-if="row.planned.length" class="ps-3 text-body-small text-medium-emphasis" data-test="prep-existing">{{ $t('ExistingPlans') }}</div>
            <!-- Prep on: where this dish's servings go, as one list (each existing plan, or a new one). Off: the plans, for information -->
            <v-radio-group v-if="row.planned.length && isOn(row)" :model-value="chosenValue(row)" density="compact" hide-details color="primary" class="ps-3 prep-choice text-body-medium"
                           @update:model-value="choose(row, $event)">
                <div v-for="plan in row.planned" :key="plan.id!" class="d-flex align-center" data-test="prep-planned">
                    <v-radio :value="'plan-' + plan.id" density="compact" class="flex-grow-1" data-test="prep-increase" :data-plan-id="plan.id">
                        <template #label>
                            <span class="text-body-medium">{{ planSummary(plan) }}<span v-if="plan.note" class="text-body-small text-medium-emphasis"> ({{ plan.note }})</span></span>
                        </template>
                    </v-radio>
                    <v-btn size="x-small" variant="text" class="text-none" data-test="prep-edit" @click="editingId = plan.id!">{{ $t('Edit') }}</v-btn>
                </div>
                <v-radio value="new" density="compact" data-test="prep-new-plan">
                    <template #label><span class="text-body-medium">{{ $t('CreateNewPlan') }}</span></template>
                </v-radio>
            </v-radio-group>
            <template v-else>
                <div v-for="plan in row.planned" :key="plan.id!" class="d-flex align-center ps-3 text-body-medium" data-test="prep-planned">
                    <span class="flex-grow-1">{{ planSummary(plan) }}<span v-if="plan.note" class="text-body-small text-medium-emphasis"> ({{ plan.note }})</span></span>
                    <v-btn size="x-small" variant="text" class="text-none" data-test="prep-edit" @click="editingId = plan.id!">{{ $t('Edit') }}</v-btn>
                </div>
            </template>

            <div v-for="(entry, index) in row.entries" :key="index" class="ps-3" :class="row.planned.length ? 'mt-1' : 'mt-n1'" data-test="prep-new-entry">
                <!-- one line with the day and servings, and the fields behind Change -->
                <div class="d-flex align-center text-body-small text-medium-emphasis" data-test="prep-summary">
                    <span class="flex-grow-1">
                        <template v-if="row.planned.length">{{ $t('NewPlan') }} · </template>{{ shortDate(entry.date) }} · {{ $t('ServingsCount', {n: entry.servings}, entry.servings) }}
                    </span>
                    <v-btn size="x-small" variant="text" class="text-none" data-test="prep-change" @click="toggleEditing(row.recipe.id!)">{{ $t('Change') }}</v-btn>
                </div>
                <div v-if="editing[row.recipe.id!]" class="d-flex align-center mt-1" data-test="prep-edit-fields">
                    <date-input v-model="entry.date" :label="$t('Date')" prepend-icon="" prepend-inner-icon="$calendar" density="compact" hide-details class="me-2"
                                  @update:model-value="entry.dateAuto = false"></date-input>
                    <v-number-input v-model="entry.servings" :label="$t('Servings')" :min="0" :precision="2" control-variant="split" density="compact" hide-details
                                    class="prep-servings" @update:model-value="entry.auto = false"></v-number-input>
                </div>
            </div>
        </div>

        <model-edit-dialog v-if="editingId" model="MealPlan" :item-id="editingId" :model-value="true" @update:model-value="onEditClosed"></model-edit-dialog>
    </div>
</template>

<script setup lang="ts">
import {computed, onMounted, PropType, ref, watch} from "vue";
import {DateTime} from "luxon";
import {useI18n} from "vue-i18n";
import DateInput from '@/components/inputs/DateInput.vue'
import {ApiApi, MealPlan, MealType, Recipe, RecipeOverview} from "@/openapi";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import PrepToggleButton from "@/components/display/PrepToggleButton.vue";
import PrepHelp from "@/components/display/PrepHelp.vue";
import {appendDishToNote, prepNote, prepServings} from "@/utils/mealplan_prep";
import {useMealPlanStore} from "@/stores/MealPlanStore";

// auto / dateAuto: the servings and the day still follow the dish; set by hand they stay what was typed
type PrepEntry = { date: Date, servings: number, auto?: boolean, dateAuto?: boolean }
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

const {t} = useI18n()
const store = useMealPlanStore()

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
// the amount to add follows the dish's servings until it is set by hand (addServings)
const followsDish = ref<Record<number, boolean>>({})
const editingId = ref<number | undefined>(undefined)
// the sub-recipes whose day and servings are open for changing, by id
const editing = ref<Record<number, boolean>>({})

const rows = computed(() => state.value.map(row => ({
    ...row,
    // one dish's worth of the sub-recipe, the same amount the shopping list uses for it
    defaultServings: prepServings({subServings: row.recipe.servings, dishServings: props.servings, dishRecipeServings: dishRecipeServings.value, stepScale: row.stepScale}),
})))

/** the plan of this sub-recipe that gets more servings, when that is what is chosen */
function increasedPlan(row: PrepRow): MealPlan | undefined {
    return row.planned.find(plan => pending.value[plan.id!] !== undefined)
}

/** Prep is on for a sub-recipe: it makes a new entry, or adds servings to a plan that is already there */
function isOn(row: PrepRow): boolean {
    return row.entries.length > 0 || increasedPlan(row) !== undefined
}

/** the sub-recipes being made */
const madeRecipeIds = computed(() => state.value.filter(isOn).map(row => row.recipe.id!))

/** the sub-recipes whose existing plan grows: its own shopping list is the one that is rescaled, so the Shopping tab has nothing to tick for them */
const plannedRecipeIds = computed(() => state.value.filter(row => increasedPlan(row) !== undefined).map(row => row.recipe.id!))

/** the servings of each prep entry still waiting to be created, by the sub-recipe's id: what the Shopping tab scales its ingredients to */
const pendingServings = computed(() => Object.fromEntries(
    state.value.filter(row => row.entries.length > 0).map(row => [row.recipe.id!, row.entries[0].servings])) as Record<number, number>)

function shortDate(date: Date): string {
    return DateTime.fromJSDate(date).toFormat('ccc M/d')
}

/** the plans the sub-recipes already have, from today up to the day of the dish: one request for all of them, which the store keeps */
function plannedOf(recipeIds: number[]) {
    return store.plannedFor(recipeIds, DateTime.now().toJSDate(), props.fromDate)
}

// what load() fetched, handed on so the Shopping tab does not fetch the dish and its sub-recipes again
const loaded = ref<{dish: Recipe, related: Recipe[]} | undefined>(undefined)

async function load() {
    state.value = []
    pending.value = {}
    followsDish.value = {}
    editing.value = {}
    loaded.value = undefined
    if (!props.recipe?.id) return
    const api = new ApiApi()
    try {
        const [dish, related] = await Promise.all([api.apiRecipeRetrieve({id: props.recipe.id}), store.relatedOf(props.recipe.id)])
        dishRecipeServings.value = dish.servings
        const foodRecipeIds = new Set(dish.steps.flatMap(step => step.ingredients.map(i => i.food?.recipe?.id)).filter((id): id is number => id != undefined))
        // opening is where the choice between adding to a plan and making a new one is made: ask fresh, not from a copy another device may
        // have made out of date (moving the dish and saving, below, use what the store holds)
        store.invalidateRecipePlans(related.map(rel => rel.id))
        // each sub-recipe is a request of its own; the plans of all of them are one
        const [subs, planned] = await Promise.all([
            Promise.all(related.map(rel => api.apiRecipeRetrieve({id: rel.id}))),
            plannedOf(related.map(rel => rel.id)),
        ])
        const loadedRows = subs.map((sub): PrepRow => {
            const scales = dish.steps.filter(step => step.stepRecipe === sub.id).map(step => Number(step.stepRecipeScale ?? 1))
            return {
                recipe: sub,
                kind: foodRecipeIds.has(sub.id!) ? 'food' : 'embedded',
                stepNumber: foodRecipeIds.has(sub.id!) ? undefined : dish.steps.findIndex(step => step.stepRecipe === sub.id) + 1 || undefined,
                stepScale: scales.length ? scales.reduce((a, b) => a + b, 0) : 1,
                planned: planned.get(sub.id!) ?? [],
                entries: [],
            }
        })
        state.value = loadedRows
        loaded.value = {dish, related: loadedRows.map(row => row.recipe)}
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }
}

// a prep entry follows the dish's servings until its servings are set by hand
watch(() => rows.value.map(row => row.defaultServings), () => {
    rows.value.forEach(row => {
        row.entries.filter(entry => entry.auto).forEach(entry => entry.servings = row.defaultServings)
        row.planned.filter(plan => followsDish.value[plan.id!] && pending.value[plan.id!] !== undefined).forEach(plan => pending.value[plan.id!] = row.defaultServings)
    })
})

onMounted(load)
watch(() => props.recipe?.id, load)

// the plans that count are the ones from today up to the dish's day: when the dish moves to another day, look again
// (a change of time within the day changes nothing), and a new plan that was not given a day of its own moves with it
watch(() => DateTime.fromJSDate(props.fromDate).toISODate(), () => {
    state.value.forEach(row => row.entries.filter(entry => entry.dateAuto).forEach(entry => entry.date = new Date(props.fromDate)))
    refreshPlanned()
})

function findRow(recipeId: number): PrepRow | undefined {
    return state.value.find(row => row.recipe.id === recipeId)
}

function newEntry(row: PrepRow): PrepEntry {
    const preview = rows.value.find(r => r.recipe.id === row.recipe.id)!
    return {date: new Date(props.fromDate), servings: preview.defaultServings, auto: true, dateAuto: true}
}

/** drop whatever was chosen for this sub-recipe: the new entry, and any servings to add to a plan */
function clearChoice(row: PrepRow) {
    row.entries = []
    row.planned.forEach(plan => {
        delete pending.value[plan.id!]
        delete followsDish.value[plan.id!]
    })
}

/** one dish's worth added to a plan that is already there, following the dish's servings from here on */
function chooseIncrease(row: PrepRow, plan: MealPlan) {
    clearChoice(row)
    pending.value[plan.id!] = rows.value.find(r => r.recipe.id === row.recipe.id)!.defaultServings
    followsDish.value[plan.id!] = true
    delete editing.value[row.recipe.id!]
}

function chooseNew(row: PrepRow) {
    clearChoice(row)
    row.entries = [newEntry(row)]
}

/** the plan to add to when nothing else is said: the latest one on or before the dish, so the batch made closest to it grows */
function defaultPlan(row: PrepRow): MealPlan {
    return [...row.planned].sort((a, b) => a.fromDate.getTime() - b.fromDate.getTime()).at(-1)!
}

/**
 * Prep on: a sub-recipe with a plan already takes this dish's servings into it, and one without plans one entry on the dish's day.
 * Off takes whatever was chosen back.
 */
function setMake(recipeId: number, make: boolean) {
    const row = findRow(recipeId)
    if (!row) return
    delete editing.value[recipeId]
    if (!make) return clearChoice(row)
    if (row.planned.length) chooseIncrease(row, defaultPlan(row))
    else row.entries = [newEntry(row)]
}

/** which option of the list is chosen: one of the existing plans (that dish's servings are added to it), or a new plan */
function chosenValue(row: PrepRow): string | undefined {
    const plan = increasedPlan(row)
    if (plan) return 'plan-' + plan.id
    return row.entries.length > 0 ? 'new' : undefined
}

/** a radio always has one chosen once Prep is on, so there is nothing to clear */
function choose(shown: PrepRow, value: string | null | undefined) {
    // the template's rows are copies: the choice is made on the row in the state
    const row = findRow(shown.recipe.id!)
    if (!row) return
    if (value === 'new') return chooseNew(row)
    const plan = row.planned.find(p => 'plan-' + p.id === value)
    if (plan) chooseIncrease(row, plan)
}

/** an existing plan as one line: its day and servings, with where they are going when this dish adds to it */
function planSummary(plan: MealPlan): string {
    const from = pending.value[plan.id!] !== undefined ? `${plan.servings} → ` : ''
    return `${shortDate(plan.fromDate)} · ${from}${t('ServingsCount', {n: totalServings(plan)}, totalServings(plan))}`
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
    followsDish.value[planId] = false
}

/** a plan's row with the plans found for it; an increase for a plan that is gone moves to the default plan, or to a new one when none is left */
function setPlanned(row: PrepRow, planned: MealPlan[]) {
    const increasing = increasedPlan(row) !== undefined
    row.planned.filter(old => !planned.some(p => p.id === old.id)).forEach(old => {
        delete pending.value[old.id!]
        delete followsDish.value[old.id!]
    })
    row.planned = planned
    if (!increasing || increasedPlan(row) !== undefined) return
    if (planned.length) chooseIncrease(row, defaultPlan(row))
    else row.entries = [newEntry(row)]
}

// a move of the dish that comes while the answer to an earlier one is on its way makes that answer stale
let plannedRequest = 0

async function refreshPlanned() {
    const request = ++plannedRequest
    try {
        const planned = await plannedOf(state.value.map(row => row.recipe.id!))
        if (request !== plannedRequest) return
        state.value.forEach(row => setPlanned(row, planned.get(row.recipe.id!) ?? []))
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }
}

async function onEditClosed(open: boolean | undefined) {
    if (open) return
    editingId.value = undefined
    store.invalidateRecipePlans(state.value.map(row => row.recipe.id!))  // changed in its own editor, which the store did not see
    await refreshPlanned()
}

/**
 * make the choices real once the dish itself is saved: add the servings to planned entries and create the new ones
 * returns every entry it touched, so the caller can show them. Each choice is dropped as soon as it is made, so after a failure
 * the next save makes only what is still missing. A failure is reported, then thrown with `touched` for what was made before it
 */
async function commit(): Promise<MealPlan[]> {
    const api = new ApiApi()
    const touched: MealPlan[] = []
    let failure: unknown
    try {
        for (const row of state.value) {
            for (const plan of row.planned) {
                const extra = pending.value[plan.id!]
                if (!extra) continue
                touched.push(await api.apiMealPlanPartialUpdate({
                    id: plan.id!,
                    patchedMealPlan: {servings: plan.servings + extra, note: appendDishToNote(plan.note, props.dishName, props.fromDate)},
                }))
                delete pending.value[plan.id!]
                delete followsDish.value[plan.id!]
            }
            for (const entry of [...row.entries]) {
                touched.push(await api.apiMealPlanCreate({
                    mealPlan: {
                        recipe: row.recipe as unknown as RecipeOverview,
                        servings: entry.servings,
                        fromDate: entry.date,
                        toDate: entry.date,
                        mealType: props.mealType!,
                        note: prepNote(props.dishName, props.fromDate),
                    },
                }))
                row.entries.splice(row.entries.indexOf(entry), 1)
            }
        }
    } catch (err) {
        failure = err
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    }
    // what was made or changed is held by the store and listed as an existing plan; nothing is loaded again
    store.upsertRecipePlans(touched)
    store.invalidateCache() // the days the store keeps do not hold these entries: the next visit asks again
    if (!failure) {
        pending.value = {}
        followsDish.value = {}
        state.value.forEach(row => row.entries = [])
    }
    await refreshPlanned()
    if (failure) throw Object.assign(failure as Error, {touched})
    return touched
}

defineExpose({rows, loaded, madeRecipeIds, plannedRecipeIds, pendingServings, setMake, addEntry, addServings, commit})
</script>

<style scoped>
.prep-servings {
    max-width: 160px;
}

/* the options read like the plan lines around them: the same font (the label inherits it instead of Vuetify's own), and the circles as
   muted as the rest of the section (the chosen one keeps its colour). The whole row is the label, so a tap anywhere on it chooses it. */
.prep-choice :deep(.v-label) {
    flex: 1 1 auto;
    padding-inline-start: 8px;
    opacity: 1;
    font-size: inherit;
    line-height: inherit;
    letter-spacing: inherit;
}

.prep-choice :deep(.v-selection-control__input) {
    opacity: var(--v-medium-emphasis-opacity);
}

.prep-choice :deep(.v-selection-control--dirty .v-selection-control__input) {
    opacity: 1;
}
</style>
