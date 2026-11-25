<template>
    <model-select v-if="!liveMode" model="ShoppingList" mode="tags" :hint="$t('LeaveEmptyForDefaultList')" v-model="selectedShoppingLists"></model-select>
    <!-- a food that is itself a recipe is made or bought, never both: Yes brings the recipe's ingredients in place of the food's own line -->
    <div v-if="makeRows.length && !liveMode" class="mt-2" data-test="shopping-make">
        <div class="text-subtitle-2 mb-1">{{ $t('Make') }}</div>
        <div v-for="row in makeRows" :key="row.recipe.id!" class="d-flex align-center mb-1" data-test="shopping-make-row">
            <span class="flex-grow-1">{{ row.recipe.name }}</span>
            <v-btn-toggle :model-value="isMade(row.recipe.id!)" density="compact" variant="outlined" mandatory divided :aria-label="$t('MakeIt', {name: row.recipe.name})"
                          @update:model-value="setMake(row.recipe.id!, $event === true)">
                <v-btn :value="true">{{ $t('Yes') }}</v-btn>
                <v-btn :value="false">{{ $t('No') }}</v-btn>
            </v-btn-toggle>
        </div>
    </div>
    <v-expansion-panels variant="accordion" v-model="panel" class="mt-2">
        <v-expansion-panel v-for="r in visibleRecipes" :key="r.recipe.id!" :value="r.recipe.id!">
            <v-expansion-panel-title>{{ r.recipe.name }}</v-expansion-panel-title>
            <v-expansion-panel-text>
                <v-table density="compact">
                    <tbody>
                    <tr v-for="e in r.entries" :key="e.ingredient?.id ?? e.entryId" @click="liveMode ? toggleEntry(e) : (e.checked = !e.checked)" class="cursor-pointer">
                        <td style="width: 1%; text-wrap: nowrap" class="pa-0">
                            <v-checkbox-btn v-if="!liveMode" v-model="e.checked" color="success"></v-checkbox-btn>
                            <v-checkbox-btn v-else :model-value="e.checked" color="success" @click.stop="toggleEntry(e)"></v-checkbox-btn>
                        </td>
                        <td style="width: 1%; text-wrap: nowrap" class="pr-1"
                            v-html="calculateFoodAmount(e.amount, entryFactor(e), useUserPreferenceStore().userSettings.useFractions)"></td>
                        <td style="width: 1%; text-wrap: nowrap" class="pr-1">
                            <template v-if="e.unit"> {{ ingredientToUnitString(e.ingredient!, entryFactor(e)) }}</template>
                        </td>
                        <td>
                            <template v-if="e.food"> {{ ingredientToFoodString(e.ingredient!, entryFactor(e)) }}</template>
                            <!-- Surface why an on-hand row is pre-unchecked: the pantry jar signals it's
                                 already stocked (with expiry tint); a distinct swap icon + the first
                                 available substitute's name signals a substitute covers it instead -
                                 not the same as having the food itself, so it gets its own icon/color
                                 (mirrors IngredientsTable.vue's identical distinction). Both stay
                                 overridable via the row checkbox (D11 P1). -->
                            <pantry-jar-indicator v-if="parseBooleanAnnotation(e.food?.inInventory)" :in-inventory="true"
                                                  :earliest-expiry="e.food?.earliestExpiry" size="x-small" class="ml-1"></pantry-jar-indicator>
                            <v-icon v-else-if="e.food?.substituteOnhand" icon="fa-solid fa-right-left" color="warning" size="x-small" class="ml-1"
                                    :aria-label="substituteAvailableLabel(e.food, $t)"></v-icon>
                            <span v-if="!parseBooleanAnnotation(e.food?.inInventory) && e.food?.substituteOnhand" class="text-caption text-medium-emphasis ml-1">
                                ({{ e.food?.availableSubstitutes?.[0]?.name }})
                            </span>
                        </td>
                    </tr>
                    </tbody>
                </v-table>
            </v-expansion-panel-text>
        </v-expansion-panel>
    </v-expansion-panels>
    <v-number-input v-model="servings" class="mt-3" control-variant="split" :label="$t('Servings')" :precision="2" :disabled="loading || liveMode"></v-number-input>
    <v-row v-if="!liveMode" class="mt-1" no-gutters align="center">
        <v-spacer></v-spacer>
        <v-btn prepend-icon="$create" color="create" @click="createShoppingListRecipe()" :disabled="loading">{{ $t('Add_to_Shopping') }}</v-btn>
    </v-row>
</template>

<script setup lang="ts">

import {computed, onMounted, PropType, ref} from "vue";
import {ApiApi, MealPlan, Recipe, RecipeFlat, RecipeOverview, ShoppingList, ShoppingListEntry, type ShoppingListEntryBulkCreate, ShoppingListRecipe} from "@/openapi";
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";
import {ShoppingDialogRecipe, ShoppingDialogRecipeEntry} from "@/types/Shopping";
import {calculateFoodAmount} from "@/utils/number_utils";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import {useShoppingStore} from "@/stores/ShoppingStore";
import {ingredientToUnitString, ingredientToFoodString, parseBooleanAnnotation} from "@/utils/model_utils.ts";
import {substituteAvailableLabel} from "@/utils/pantry_utils.ts";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import PantryJarIndicator from "@/components/display/PantryJarIndicator.vue";

const emit = defineEmits(['created'])

const props = defineProps({
    recipe: {type: Object as PropType<Recipe | RecipeFlat | RecipeOverview>, required: true},
    mealPlan: {type: Object as PropType<MealPlan>, required: false},
    // Called on commit when mealPlan has no id yet - lets the opener persist an unsaved plan
    // (staging/reviewing ingredients never needed one) right before entries link to it.
    onBeforeCommit: {type: Function as PropType<() => Promise<MealPlan | undefined>>, required: false},
    // When given (even an empty array), the component switches to "live" mode: checkboxes reflect
    // real ShoppingListEntry rows (matched by ingredient id) and toggling one immediately
    // creates/deletes it via the API instead of staging a single bulk commit.
    existingEntries: {type: Array as PropType<ShoppingListEntry[]>, required: false, default: undefined},
    // When given (even empty), the opener decides which foods that are recipes are being made (the meal plan's Prep section: each is its
    // own planned entry with its own shopping list), so no question is asked here. Without it the preview asks for itself.
    madeRecipeIds: {type: Array as PropType<number[]>, required: false, default: undefined},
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

/** the recipes behind the dish's foods, unless a step embeds them too (those are always part of the dish) */
const foodRecipeIds = computed(() => {
    const embedded = new Set(recipe.value.steps?.map(step => step.stepRecipe).filter(id => id != null))
    const ids = new Set<number>()
    recipe.value.steps?.forEach(step => step.ingredients.forEach(ingredient => {
        const id = ingredient.food?.recipe?.id
        if (id != undefined && !embedded.has(id)) ids.add(id)
    }))
    return ids
})

const makeRows = computed(() => props.madeRecipeIds !== undefined ? [] : relatedRecipes.value.filter(r => foodRecipeIds.value.has(r.id!)).map(r => ({recipe: r})))

function isMade(recipeId: number): boolean {
    return props.madeRecipeIds !== undefined ? props.madeRecipeIds.includes(recipeId) : !!makeChoice.value[recipeId]
}

function setMake(recipeId: number, make: boolean) {
    makeChoice.value[recipeId] = make
}

/**
 * what the list shows: a made food's recipe in place of the food's own line. When the opener decides (the meal plan), that recipe is
 * its own planned entry, so it has no panel here at all. Rows keep their ticks while hidden, so changing your mind loses nothing.
 */
const visibleRecipes = computed(() => {
    if (liveMode.value) return dialogRecipes.value
    return dialogRecipes.value
        .filter(r => !foodRecipeIds.value.has(r.recipe.id!) || (props.madeRecipeIds === undefined && isMade(r.recipe.id!)))
        .map(r => ({...r, entries: r.entries.filter(e => !(e.food?.recipe?.id != undefined && foodRecipeIds.value.has(e.food.recipe.id) && isMade(e.food.recipe.id)))}))
})

const ingredientFactor = computed(() => {
    return servings.value / ((recipe.value.servings != undefined) ? recipe.value.servings : 1)
})

/** the factor for one row: the recipe's servings factor, times the fraction of an embedded recipe its step uses */
function entryFactor(entry: ShoppingDialogRecipeEntry): number {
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

/**
 * load data for the given recipe and all of its related recipes
 */
function loadRecipeData() {
    let api = new ApiApi()
    let promises: Promise<any>[] = []
    loading.value = true

    let recipeRequest = api.apiRecipeRetrieve({id: props.recipe.id!}).then(r => {
        recipe.value = r
        servings.value = props.mealPlan?.servings || (r.servings ? r.servings : 1)
        panel.value = r.id!
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    })
    promises.push(recipeRequest)

    api.apiRecipeRelatedList({id: props.recipe.id!}).then(r => {
        r.forEach(rs => {
            let p = api.apiRecipeRetrieve({id: rs.id!}).then(recipe => {
                relatedRecipes.value.push(recipe)
            })
            promises.push(p)
        })

        Promise.allSettled(promises).then(() => {
            loading.value = false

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
                                checked: liveMode.value ? existing != undefined
                                    : (ingredient.food ? !(ingredient.food.ignoreShopping || ingredient.food.foodOnhand || ingredient.food.substituteOnhand) : true),
                                entryId: existing?.id,
                            })
                        }
                    })
                })

                dialogRecipes.value.push(dialogRecipe)
            })
        })
    })
}

/**
 * creates a shopping list recipe from all selected ingredients
 */
async function createShoppingListRecipe() {
    let api = new ApiApi()
    loading.value = true

    let mealPlanId = props.mealPlan?.id
    if (!mealPlanId && props.onBeforeCommit) {
        const savedPlan = await props.onBeforeCommit()
        if (!savedPlan?.id) {
            // save failed (e.g. a required field) - the opener already surfaced the error
            loading.value = false
            return
        }
        mealPlanId = savedPlan.id
    }

    let shoppingListRecipe = {
        recipe: props.recipe.id,
        servings: servings.value,
    } as ShoppingListRecipe

    if (mealPlanId) {
        shoppingListRecipe.mealplan = mealPlanId
    }

    let shoppingListEntries = {
        entries: [],
        shoppingListsIds: selectedShoppingLists.value.map(sl => sl.id!)
    } as ShoppingListEntryBulkCreate

    visibleRecipes.value.forEach(dialogRecipe => {
        dialogRecipe.entries.forEach(entry => {
            if (entry.checked) {
                shoppingListEntries.entries.push({
                    amount: entry.amount * (servings.value / (recipe.value.servings ? recipe.value.servings : 1)) * (entry.scale ?? 1),
                    foodId: entry.food ? entry.food.id! : null,
                    unitId: entry.unit ? entry.unit.id! : null,
                    ingredientId: entry.ingredient ? entry.ingredient.id! : null,
                })
            }
        })
    })

    api.apiShoppingListRecipeCreate({shoppingListRecipe: shoppingListRecipe}).then(slr => {
        api.apiShoppingListRecipeBulkCreateEntriesCreate({id: slr.id!, shoppingListEntryBulkCreate: shoppingListEntries}).then(r => {
            useMessageStore().addPreparedMessage(PreparedMessage.CREATE_SUCCESS)
            emit('created')
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
        }).finally(() => {
            loading.value = false
        })
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    })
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
        useShoppingStore().deleteObject(toDelete, true).finally(() => pendingToggle.delete(entry))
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
        }).finally(() => pendingToggle.delete(entry))
    }
}

</script>
