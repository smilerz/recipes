<template>
    <model-select v-if="!liveMode && !props.hostLists" model="ShoppingList" mode="tags" :hint="$t('LeaveEmptyForDefaultList')" v-model="selectedShoppingLists"></model-select>
    <!-- every related recipe has a Prep button: on the food's own line, or on a row of its own for a recipe a step embeds. Pressing it turns the
         row into the recipe's ingredients, in place; the button then says Shop (back to the shopping line) or Skip (nothing is added). -->
    <prep-help v-if="relatedRecipes.length && !liveMode && madeRecipeIds === undefined && !props.hideHelp" class="d-flex flex-wrap justify-end mt-1"></prep-help>
    <request-state v-if="recipeRead.state === 'loading' || recipeRead.state === 'error'" :request="recipeRead" inline></request-state>
    <v-expansion-panels variant="accordion" v-model="panel" class="mt-2">
        <v-expansion-panel v-for="r in panels" :key="r.recipe.id!" :value="r.recipe.id!">
            <v-expansion-panel-title>{{ r.recipe.name }}</v-expansion-panel-title>
            <v-expansion-panel-text>
                <v-table density="compact">
                    <tbody>
                    <tr v-for="item in r.items" :key="item.key"
                        :data-test="item.type === 'recipe' ? 'prep-row' : item.type === 'ingredient' ? 'prep-ingredient' : 'shopping-row'"
                        :data-recipe-id="item.recipeId" :data-food-id="item.entry?.food?.id"
                        :class="item.type === 'recipe' ? 'prep-recipe-row' : 'cursor-pointer'"
                        @click="item.entry && (liveMode ? toggleEntry(item.entry) : (item.entry.checked = !item.entry.checked))">
                        <td v-if="item.type === 'recipe'" colspan="4" class="py-1">
                            <div class="d-flex align-center">
                                <span class="flex-grow-1 font-weight-medium">{{ item.row!.stepNumber ? $t('StepRecipeRow', {n: item.row!.stepNumber, name: item.row!.recipe.name}) : item.row!.recipe.name }}</span>
                                <span v-if="item.row!.locked" class="text-body-small text-medium-emphasis me-2">{{ $t('AlreadyPlanned') }}</span>
                                <prep-toggle-button :model-value="item.row!.on" :kind="item.row!.kind" :name="item.row!.recipe.name" :disabled="item.row!.locked"
                                                    @update:model-value="setMake(item.row!.recipe.id!, $event)"></prep-toggle-button>
                            </div>
                        </td>
                        <template v-else>
                            <td style="width: 1%; text-wrap: nowrap" class="pa-0" :class="{'ps-4': item.type === 'ingredient'}">
                                <v-checkbox-btn v-if="!liveMode" v-model="item.entry!.checked" color="success"></v-checkbox-btn>
                                <v-checkbox-btn v-else :model-value="item.entry!.checked" color="success" @click.stop="toggleEntry(item.entry!)"></v-checkbox-btn>
                            </td>
                            <td style="width: 1%; text-wrap: nowrap" class="pr-1"><food-amount :amount="item.entry!.amount" :factor="entryFactor(item.entry!)"></food-amount></td>
                            <td style="width: 1%; text-wrap: nowrap" class="pr-1">
                                <template v-if="item.entry!.unit"> {{ ingredientToUnitString(item.entry!.ingredient!, entryFactor(item.entry!)) }}</template>
                            </td>
                            <td>
                              <div class="d-flex align-center flex-wrap">
                                <span class="flex-grow-1">
                                <template v-if="item.entry!.food"> {{ ingredientToFoodString(item.entry!.ingredient!, entryFactor(item.entry!)) }}</template>
                                <food-status-cues :food="item.entry!.food"></food-status-cues>
                                </span>
                                <!-- the Prep button sits at the end of the food's own cell, so it adds no column to squeeze the names on a phone -->
                                <span v-if="item.row" class="ms-2" @click.stop>
                                    <prep-toggle-button :model-value="item.row.on" :kind="item.row.kind" :name="item.row.recipe.name" :disabled="item.row.locked"
                                                        @update:model-value="setMake(item.row.recipe.id!, $event)"></prep-toggle-button>
                                </span>
                              </div>
                            </td>
                        </template>
                    </tr>
                    </tbody>
                </v-table>
            </v-expansion-panel-text>
        </v-expansion-panel>
    </v-expansion-panels>
    <scalable-number-input v-model="servings" class="mt-3" :label="$t('Servings')" :disabled="loading || liveMode"></scalable-number-input>
    <v-row v-if="!liveMode && !props.externalCommit" class="mt-1" no-gutters align="center">
        <v-spacer></v-spacer>
        <v-btn prepend-icon="$shopping" variant="tonal" color="success" @click="createShoppingListRecipe()" :disabled="loading || failed">{{ $t('Add_to_Shopping') }}</v-btn>
    </v-row>
</template>

<script setup lang="ts">

import {computed, nextTick, onMounted, PropType, ref, watch} from "vue";
import {MealPlan, Recipe, RecipeFlat, RecipeOverview, ShoppingList, ShoppingListEntry, type ShoppingListEntryBulkCreate, ShoppingListRecipe} from "@/openapi";
import {api} from "@/api/client";
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";
import {ShoppingDialogRecipe, ShoppingDialogRecipeEntry} from "@/types/Shopping";
import FoodAmount from "@/components/display/FoodAmount.vue";
import {useShoppingStore} from "@/stores/ShoppingStore";
import {ingredientToUnitString, ingredientToFoodString} from "@/utils/model_utils.ts";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import FoodStatusCues from "@/components/display/FoodStatusCues.vue";
import PrepToggleButton from "@/components/display/PrepToggleButton.vue";
import PrepHelp from "@/components/display/PrepHelp.vue";
import ScalableNumberInput from "@/components/inputs/ScalableNumberInput.vue";
import RequestState from "@/components/common/RequestState.vue";
import {useApiRequest} from "@/composables/useApiRequest";

const emit = defineEmits(['created', 'make'])

const props = defineProps({
    recipe: {type: Object as PropType<Recipe | RecipeFlat | RecipeOverview>, required: true},
    mealPlan: {type: Object as PropType<MealPlan>, required: false},
    /** a host that reviews several recipes at once picks the shopping lists once for all of them: no picker of its own, these are used */
    hostLists: {type: Array as PropType<ShoppingList[]>, required: false, default: undefined},
    /** the host explains the review once, so the preview leaves its help box out */
    hideHelp: {type: Boolean, default: false},
    /** the host says one thing when it has added everything, so the preview does not */
    quiet: {type: Boolean, default: false},
    /** the host draws the Add button (in its footer) and calls `createShoppingListRecipe` */
    externalCommit: {type: Boolean, default: false},
    // Called on commit when mealPlan has no id yet - lets the opener persist an unsaved plan
    // (staging/reviewing ingredients never needed one) right before entries link to it.
    onBeforeCommit: {type: Function as PropType<() => Promise<MealPlan | undefined>>, required: false},
    // When given (even an empty array), the component switches to "live" mode: checkboxes reflect
    // real ShoppingListEntry rows (matched by ingredient id) and toggling one immediately
    // creates/deletes it via the API instead of staging a single bulk commit.
    existingEntries: {type: Array as PropType<ShoppingListEntry[]>, required: false, default: undefined},
    // When given (even empty), the opener owns the answer to "make it?" for each related recipe (the meal plan's Prep section: a Yes
    // plans a prep entry with its own shopping list). The question is still asked here, but it is passed up through `make` and the answer
    // comes back through this prop. Without it the preview keeps the answer itself.
    madeRecipeIds: {type: Array as PropType<number[]>, required: false, default: undefined},
    // Recipes already planned in the meal plan: made, and they have their own list, so nothing is listed to tick and the answer cannot be changed here.
    // the dish and its related recipes when the opener has already loaded them (skips fetching them again)
    preloaded: {type: Object as PropType<{dish: Recipe, related: Recipe[]}>, required: false},
    lockedRecipeIds: {type: Array as PropType<number[]>, required: false, default: () => []},
    // The servings of each prep entry that is waiting to be created, by the sub-recipe's id: the ingredients listed to tick are scaled to it.
    prepServings: {type: Object as PropType<Record<number, number>>, required: false, default: () => ({})},
    // The prep entry the opener created for a sub-recipe, once saved: the ticked ingredients become its own shopping list.
    prepEntryFor: {type: Function as PropType<(recipeId: number) => MealPlan | undefined>, required: false},
})

const liveMode = computed(() => props.existingEntries !== undefined)

const existingEntryByIngredient = computed(() => {
    let m = new Map<number, ShoppingListEntry>()
    ;(props.existingEntries ?? []).forEach(e => {
        if (e.ingredient != null) m.set(e.ingredient, e)
    })
    return m
})

const servings = defineModel<number>('servings', {default: 1})

const loading = ref(false)
const panel = ref(0)

const selectedShoppingLists = ref([] as ShoppingList[])
const recipe = ref({} as Recipe)
const relatedRecipes = ref([] as Recipe[])

const dialogRecipes = ref([] as ShoppingDialogRecipe[])

// the make / buy choice per food that is a recipe, by the recipe's id; not remembered, every opening starts at buying
const makeChoice = ref({} as Record<number, boolean>)

// every related recipe is treated alike, whether a food links to it or a step embeds it: made (its ingredients to tick) or not
const makeRows = computed(() => relatedRecipes.value.map(r => ({recipe: r})))
const relatedIds = computed(() => new Set(relatedRecipes.value.map(r => r.id!)))

function isMade(recipeId: number): boolean {
    return props.madeRecipeIds !== undefined ? props.madeRecipeIds.includes(recipeId) : !!makeChoice.value[recipeId]
}

function isLocked(recipeId: number): boolean {
    return props.lockedRecipeIds.includes(recipeId)
}

function setMake(recipeId: number, make: boolean) {
    if (props.madeRecipeIds !== undefined) {
        emit('make', recipeId, make)  // the opener owns the answer and hands it back through madeRecipeIds
    } else {
        makeChoice.value[recipeId] = make
    }
}

/**
 * what the list shows: a recipe that is made gets a panel with its ingredients to tick, and the line of a food that links to it goes (a
 * recipe a step embeds has no line). One that is already planned has its own list and shows no panel. Rows keep their ticks while hidden,
 * so changing your mind loses nothing.
 */
const visibleRecipes = computed(() => {
    if (liveMode.value) return dialogRecipes.value
    return dialogRecipes.value
        .filter(r => !relatedIds.value.has(r.recipe.id!) || (isMade(r.recipe.id!) && !isLocked(r.recipe.id!)))
        .map(r => ({...r, entries: r.entries.filter(e => !(e.food?.recipe?.id != undefined && isMade(e.food.recipe.id)))}))
})

/** a related recipe as a row of the dish's panel: on (its ingredients replace the line), locked (already planned), and what kind of line it has */
type RecipeRow = {recipe: Recipe, kind: 'food' | 'embedded', stepNumber?: number, on: boolean, locked: boolean, entries: ShoppingDialogRecipeEntry[]}
type PanelItem = {key: string, type: 'entry' | 'recipe' | 'ingredient', entry?: ShoppingDialogRecipeEntry, row?: RecipeRow, recipeId?: number}

/**
 * what the panels show. Live mode: a panel per recipe, as it always was. Otherwise one panel, the dish's: its own lines, each food that is a
 * recipe with a Prep button, and a row of its own for each recipe a step embeds. A recipe that is on turns its line into its ingredients.
 */
const panels = computed(() => {
    if (liveMode.value) {
        return dialogRecipes.value.map(r => ({recipe: r.recipe, items: r.entries.map((entry, i) => ({key: `e${r.recipe.id}-${i}`, type: 'entry', entry} as PanelItem))}))
    }
    const dish = dialogRecipes.value[0]
    if (!dish) return []
    const rowFor = (related: Recipe, kind: 'food' | 'embedded'): RecipeRow => ({
        recipe: related, kind, on: isMade(related.id!), locked: isLocked(related.id!),
        // a recipe a step embeds says which step it comes from, so it is not taken for an ingredient
        stepNumber: kind === 'embedded' ? recipe.value.steps.findIndex(step => step.stepRecipe === related.id) + 1 || undefined : undefined,
        entries: dialogRecipes.value.find(d => d.recipe.id === related.id)?.entries ?? [],
    })
    const items: PanelItem[] = []
    const placed = new Set<number>()
    const addRecipe = (row: RecipeRow) => {
        items.push({key: `r${row.recipe.id}`, type: 'recipe', row, recipeId: row.recipe.id})
        if (row.on && !row.locked) row.entries.forEach((entry, i) => items.push({key: `i${row.recipe.id}-${i}`, type: 'ingredient', entry, recipeId: row.recipe.id}))
    }
    dish.entries.forEach((entry, i) => {
        const id = entry.food?.recipe?.id
        const related = id != undefined ? relatedRecipes.value.find(r => r.id === id) : undefined
        if (!related) {
            items.push({key: `e${i}`, type: 'entry', entry})
            return
        }
        const row = rowFor(related, 'food')
        if (!row.on) {
            items.push({key: `e${i}`, type: 'entry', entry, row})  // the line stays, with its Prep button
        } else if (!placed.has(related.id!)) {
            addRecipe(row)  // the line becomes the recipe, once
        }
        placed.add(related.id!)
    })
    relatedRecipes.value.filter(r => !placed.has(r.id!)).forEach(r => addRecipe(rowFor(r, 'embedded')))
    return [{recipe: dish.recipe, items}]
})

// what the reader chose here and would lose by closing: the servings, the lists, what to make and what is ticked. Live mode saves each
// tick at once, so it has nothing to lose
const choices = computed(() => JSON.stringify([
    servings.value,
    selectedShoppingLists.value.map(list => list.id),
    Object.keys(makeChoice.value).filter(id => makeChoice.value[Number(id)]),
    dialogRecipes.value.flatMap(r => r.entries.map(entry => entry.checked)),
]))
const loadedChoices = ref<string>()
const dirty = computed(() => !liveMode.value && loadedChoices.value !== undefined && choices.value !== loadedChoices.value)
// whether closing would lose a choice, for the dialog around this to ask first
const unsaved = defineModel<boolean>('dirty', {default: false})
watch(dirty, value => unsaved.value = value, {immediate: true})

const ingredientFactor = computed(() => {
    return servings.value / Math.max(recipe.value.servings ?? 1, 1)
})

/**
 * the factor for one row: for a prep entry's ingredients, its servings over the sub-recipe's own; otherwise the recipe's servings factor,
 * times the fraction of an embedded recipe its step uses
 */
function entryFactor(entry: ShoppingDialogRecipeEntry): number {
    if (entry.prepFor != undefined) {
        const sub = relatedRecipes.value.find(r => r.id === entry.prepFor)
        return (props.prepServings[entry.prepFor] ?? sub?.servings ?? 1) / (sub?.servings || 1)
    }
    return ingredientFactor.value * (entry.scale ?? 1)
}

/** how much of a related recipe the parent's steps use: their step_recipe_scale added up, 1 when no step embeds it */
function embeddedScale(related: Recipe): number {
    const scales = recipe.value.steps.filter(step => step.stepRecipe === related.id).map(step => Number(step.stepRecipeScale ?? 1))
    return related.id === recipe.value.id || scales.length === 0 ? 1 : scales.reduce((a, b) => a + b, 0)
}

onMounted(() => {
    loadRecipeData()
})

/** the rows of the panel: each recipe's ingredients as lines that can be ticked */
function buildDialogRecipes() {
    let allRecipes = [recipe.value].concat(relatedRecipes.value)

    allRecipes.forEach(recipe => {
        let dialogRecipe = {
            recipe: recipe,
            entries: [] as ShoppingDialogRecipeEntry[]
        } as ShoppingDialogRecipe

        recipe.steps.forEach(step => {
            step.ingredients.forEach(ingredient => {
                if (!ingredient.isHeader) {
                    const existing = liveMode.value ? existingEntryByIngredient.value.get(ingredient.id!) : undefined
                    dialogRecipe.entries.push({
                        amount: ingredient.amount,
                        food: ingredient.food,
                        unit: ingredient.unit,
                        ingredient: ingredient,
                        scale: embeddedScale(recipe),
                        prepFor: props.madeRecipeIds !== undefined && relatedIds.value.has(recipe.id!) ? recipe.id : undefined,
                        checked: liveMode.value ? existing != undefined
                            : (ingredient.food ? !(ingredient.food.ignoreShopping || ingredient.food.foodOnhand || ingredient.food.substituteOnhand) : true),
                        entryId: existing?.id,
                    })
                }
            })
        })

        dialogRecipes.value.push(dialogRecipe)
    })
}

/** what the dialog opened with; taken a tick later, once servings bound by the opener have come back down */
function rememberLoadedChoices() {
    nextTick(() => loadedChoices.value = choices.value)
}

/** the recipe and the recipes related to it; a failure of either of the two leaves nothing to tick, a related recipe that fails is left out */
const recipeRead = useApiRequest(async signal => {
    const dishRequest = api().apiRecipeRetrieve({id: props.recipe.id!}).then(r => {
        if (signal.aborted) return
        recipe.value = r
        servings.value = props.mealPlan?.servings || (r.servings ? r.servings : 1)
        panel.value = r.id!
    })
    const relatedRequest = api().apiRecipeRelatedList({id: props.recipe.id!})
        .then(list => Promise.allSettled(list.map(rs => api().apiRecipeRetrieve({id: rs.id!}))))

    const [, results] = await Promise.all([dishRequest, relatedRequest])
    if (signal.aborted) return false
    // in the order the server relates them, not the order they answered in
    relatedRecipes.value = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
    buildDialogRecipes()
    rememberLoadedChoices()
    return true
}, {keep: 'clear'})

/** nothing was read, so there is nothing to add */
const failed = computed(() => recipeRead.state === 'error')
// Retry comes back here too
watch(() => recipeRead.state, state => loading.value = state === 'loading')

/**
 * load data for the given recipe and all of its related recipes
 */
function loadRecipeData() {
    loading.value = true

    // the opener already has them (the meal plan's Prep section loaded the same recipes): nothing to fetch
    if (props.preloaded && props.preloaded.dish.id === props.recipe.id) {
        recipe.value = props.preloaded.dish
        servings.value = props.mealPlan?.servings || (props.preloaded.dish.servings ? props.preloaded.dish.servings : 1)
        panel.value = props.preloaded.dish.id!
        relatedRecipes.value = [...props.preloaded.related]
        buildDialogRecipes()
        rememberLoadedChoices()
        loading.value = false
        return
    }

    recipeRead.run()
}

/** one ticked row as the bulk endpoint takes it */
function bulkEntry(entry: ShoppingDialogRecipeEntry) {
    return {
        amount: entry.amount * entryFactor(entry),
        foodId: entry.food?.id as number,
        unitId: entry.unit ? entry.unit.id! : null,
        ingredientId: entry.ingredient ? entry.ingredient.id! : null,
    }
}

/**
 * creates a shopping list recipe from all selected ingredients; opened from the meal plan, what is ticked under a sub-recipe that is
 * being made becomes the shopping list of its prep entry instead
 */
async function createShoppingListRecipe(): Promise<boolean> {
    // a host asks each of its reviews: one that could not be read must not make an empty list
    if (failed.value) return false
    loading.value = true

    // read now: saving the plan makes the opener create the prep entries, which changes what is being made
    const prepLists = props.madeRecipeIds === undefined ? [] : visibleRecipes.value
        .filter(r => r.entries.some(e => e.prepFor != undefined))
        .map(r => ({recipeId: r.recipe.id!, servings: props.prepServings[r.recipe.id!], entries: r.entries.filter(e => e.checked).map(bulkEntry)}))

    let mealPlanId = props.mealPlan?.id
    if ((!mealPlanId || prepLists.length > 0) && props.onBeforeCommit) {
        const savedPlan = await props.onBeforeCommit().catch(err => {
            useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
            return undefined
        })
        if (!savedPlan?.id) {
            // save failed (e.g. a required field) - the opener already surfaced the error
            loading.value = false
            return false
        }
        mealPlanId = mealPlanId ?? savedPlan.id
    }

    let shoppingListRecipe = {
        recipe: props.recipe.id,
        servings: servings.value,
    } as ShoppingListRecipe

    if (mealPlanId) {
        shoppingListRecipe.mealplan = mealPlanId
    }

    const shoppingListsIds = (props.hostLists ?? selectedShoppingLists.value).map(sl => sl.id!)
    let shoppingListEntries = {
        entries: [],
        shoppingListsIds,
    } as ShoppingListEntryBulkCreate

    visibleRecipes.value.forEach(dialogRecipe => {
        dialogRecipe.entries.forEach(entry => {
            if (entry.checked && entry.prepFor == undefined) {
                shoppingListEntries.entries.push(bulkEntry(entry))
            }
        })
    })

    // what this press has made, so a failure can take it back: a half-filled list would be added again by the next try
    const made: number[] = []
    try {
        const slr = await api().apiShoppingListRecipeCreate({shoppingListRecipe: shoppingListRecipe})
        made.push(slr.id!)
        await api().apiShoppingListRecipeBulkCreateEntriesCreate({id: slr.id!, shoppingListEntryBulkCreate: shoppingListEntries})
        for (const list of prepLists) {
            const prepEntry = props.prepEntryFor?.(list.recipeId)
            if (!prepEntry?.id || list.entries.length === 0) continue
            const prepSlr = await api().apiShoppingListRecipeCreate({shoppingListRecipe: {recipe: list.recipeId, servings: list.servings, mealplan: prepEntry.id} as ShoppingListRecipe})
            made.push(prepSlr.id!)
            await api().apiShoppingListRecipeBulkCreateEntriesCreate({id: prepSlr.id!, shoppingListEntryBulkCreate: {entries: list.entries, shoppingListsIds} as ShoppingListEntryBulkCreate})
        }
        if (!props.quiet) useMessageStore().addPreparedMessage(PreparedMessage.CREATE_SUCCESS)
        emit('created')
        return true
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
        for (const id of made) {
            await api().apiShoppingListRecipeDestroy({id}).catch(e => useMessageStore().addError(ErrorMessageType.DELETE_ERROR, e))
        }
        return false
    } finally {
        loading.value = false
    }
}

/**
 * live mode only: immediately create or delete the real ShoppingListEntry backing this row,
 * instead of staging it for a later bulk commit. Reuses the shopping store's create/delete so
 * the change also gets undo-stack support and stays consistent with the rest of the app.
 */
// Re-entrancy guard: a rapid double-tap on the same row before its in-flight create/delete
// settles would otherwise build a delete payload from entry.entryId while it's still unset
// (the create hasn't resolved yet), firing a broken DELETE and orphaning the entry the create
// eventually returns. Tracks by row object reference — stable across renders for a given entry.
const pendingToggle = new WeakSet<ShoppingDialogRecipeEntry>()

function toggleEntry(entry: ShoppingDialogRecipeEntry) {
    if (pendingToggle.has(entry)) return
    if (entry.checked) {
        // Intentionally partial - deleteObject() only reads .id off this, createObject() below
        // sends the object as-is to the create endpoint which fills in the rest server-side.
        const toDelete = {
            id: entry.entryId,
            amount: entry.amount,
            unit: entry.unit,
            food: entry.food,
            ingredient: entry.ingredient?.id,
        } as unknown as ShoppingListEntry
        entry.checked = false
        entry.entryId = undefined
        pendingToggle.add(entry)
        useShoppingStore().deleteObject(toDelete, true).then(deleted => {
            // still on the list: the row stays ticked and keeps its entry
            if (deleted === false) {
                entry.checked = true
                entry.entryId = toDelete.id
            }
        }).finally(() => pendingToggle.delete(entry))
    } else {
        const toCreate = {
            amount: entry.amount * entryFactor(entry),
            unit: entry.unit,
            food: entry.food,
            ingredient: entry.ingredient?.id,
        } as unknown as ShoppingListEntry
        if (props.mealPlan?.id) toCreate.mealplanId = props.mealPlan.id
        entry.checked = true
        pendingToggle.add(entry)
        useShoppingStore().createObject(toCreate, true).then(r => {
            entry.entryId = r?.id
            if (!r) entry.checked = false
        }).finally(() => pendingToggle.delete(entry))
    }
}


/**
 * the lines it would add, as a host that reviews several recipes at once reads them: each with the amount scaled to the servings and the recipe
 * it is for. The entry is the very row ticked here, so a tick written through it shows in this review and is what is committed.
 */
const rows = computed(() => visibleRecipes.value.flatMap(r => r.entries.filter(e => e.prepFor == undefined)
    .map(entry => ({entry, amount: entry.amount * entryFactor(entry), source: r.recipe.name!}))))

/** the sub-recipes this dish could be made with, as the dish's panel offers them: on (made), locked (already planned), and what kind of line they have */
const prepRows = computed(() => {
    const seen = new Map<number, RecipeRow>()
    panels.value.flatMap(p => p.items).forEach(item => { if (item.row && !seen.has(item.row.recipe.id!)) seen.set(item.row.recipe.id!, item.row) })
    // the food a recipe is made into, when a line of the dish links to it: it carries the pantry and shopping list marks
    const foodOf = (recipeId: number) => dialogRecipes.value[0]?.entries.find(entry => entry.food?.recipe?.id === recipeId)?.food
    return [...seen.values()].map(({recipe, kind, on, locked}) => ({recipe, kind, on, locked, food: foodOf(recipe.id!)}))
})

defineExpose({createShoppingListRecipe, loading, failed, rows, prepRows, setMake})
</script>

<style scoped>
/* a recipe's header row is tinted, so it reads as a different thing from the ingredient lines around it */
.prep-recipe-row > td {
    background: rgba(var(--v-theme-on-surface), 0.05);
}
</style>
