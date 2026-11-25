<template>
    <!-- the sub-recipes of a dish (simple syrup in a daiquiri): make one, which plans it, or see where it is already planned -->
    <div v-if="rows.length" class="prep-section mb-3" data-test="prep-section">
        <div class="text-subtitle-2 mb-1">{{ $t('PrepSection') }}</div>

        <div v-for="row in rows" :key="row.recipe.id!" class="mb-3" data-test="prep-row">
            <div class="d-flex align-center">
                <span class="flex-grow-1">{{ row.recipe.name }}</span>
                <!-- nothing planned yet: ask. Once something is planned the answer is already yes, so the entries are shown instead -->
                <v-btn-toggle v-if="!row.planned.length" :model-value="row.entries.length > 0" density="compact" variant="outlined" mandatory divided
                              :aria-label="$t('MakeIt', {name: row.recipe.name})" data-test="prep-make" @update:model-value="setMake(row.recipe.id!, $event === true)">
                    <v-btn :value="true">{{ $t('Yes') }}</v-btn>
                    <v-btn :value="false">{{ $t('No') }}</v-btn>
                </v-btn-toggle>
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

            <div v-for="(entry, index) in row.entries" :key="index" class="d-flex align-center ps-3 mt-1" data-test="prep-new-entry">
                <v-date-input v-model="entry.date" :label="$t('Date')" prepend-icon="" prepend-inner-icon="$calendar" density="compact" hide-details class="me-2"></v-date-input>
                <v-number-input v-model="entry.servings" :label="$t('Servings')" :min="0" :precision="2" control-variant="split" density="compact" hide-details
                                class="prep-servings"></v-number-input>
                <v-btn v-if="row.planned.length || row.entries.length > 1" icon="$delete" size="small" variant="text" :aria-label="$t('Remove')" @click="row.entries.splice(index, 1)"></v-btn>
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
import {appendDishToNote, prepNote, prepServings} from "@/utils/mealplan_prep";

type PrepEntry = { date: Date, servings: number }
type PrepRow = {
    recipe: Recipe,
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
    // the dish's own "add to shopping": prep entries go on the list when the dish does
    addShopping: {type: Boolean, default: false},
})

const state = ref<PrepRow[]>([])
const dishRecipeServings = ref<number | undefined>(undefined)
// servings to add to an already planned entry, by plan id; applied when the dish is saved
const pending = ref<Record<number, number>>({})
const editingId = ref<number | undefined>(undefined)

const rows = computed(() => state.value.map(row => ({
    ...row,
    // one dish's worth of the sub-recipe, the same amount the shopping list uses for it
    defaultServings: prepServings({subServings: row.recipe.servings, dishServings: props.servings, dishRecipeServings: dishRecipeServings.value, stepScale: row.stepScale}),
})))

/** the sub-recipes being made: a Yes that is waiting to be saved, or an entry that is already planned */
const madeRecipeIds = computed(() => state.value.filter(row => row.entries.length > 0 || row.planned.length > 0).map(row => row.recipe.id!))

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

async function load() {
    state.value = []
    pending.value = {}
    if (!props.recipe?.id) return
    const api = new ApiApi()
    try {
        const [dish, related] = await Promise.all([api.apiRecipeRetrieve({id: props.recipe.id}), api.apiRecipeRelatedList({id: props.recipe.id})])
        dishRecipeServings.value = dish.servings
        const loaded: PrepRow[] = []
        for (const rel of related) {
            const sub = await api.apiRecipeRetrieve({id: rel.id!})
            const scales = dish.steps.filter(step => step.stepRecipe === sub.id).map(step => Number(step.stepRecipeScale ?? 1))
            loaded.push({
                recipe: sub,
                stepScale: scales.length ? scales.reduce((a, b) => a + b, 0) : 1,
                planned: await loadPlanned(api, sub.id!),
                entries: [],
            })
        }
        state.value = loaded
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }
}

onMounted(load)
watch(() => props.recipe?.id, load)

function findRow(recipeId: number): PrepRow | undefined {
    return state.value.find(row => row.recipe.id === recipeId)
}

function newEntry(row: PrepRow): PrepEntry {
    const preview = rows.value.find(r => r.recipe.id === row.recipe.id)!
    return {date: new Date(props.fromDate), servings: preview.defaultServings}
}

/** Yes plans one entry on the dish's day; No takes the entries back */
function setMake(recipeId: number, make: boolean) {
    const row = findRow(recipeId)
    if (!row) return
    row.entries = make ? [newEntry(row)] : []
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
                    addshopping: props.addShopping,
                },
            }))
        }
    }
    pending.value = {}
    await load()
    return touched
}

defineExpose({rows, madeRecipeIds, setMake, addEntry, addServings, commit})
</script>

<style scoped>
.prep-servings {
    max-width: 160px;
}
</style>
