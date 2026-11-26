import {Food, FoodShopping, Ingredient, Recipe, ShoppingList, ShoppingListEntry, SupermarketCategory, Unit} from "@/openapi";

/**
 * enum of different options a shopping list can be grouped by
 */
export enum ShoppingGroupingOptions {
    CATEGORY = 'Category',
    CREATED_BY = 'CreatedBy',
    RECIPE = 'Recipe',
}

/**
 * Top level structure for calculated (grouped categories/foods/entries) shopping list
 * build by the ShoppingStore for usage in UI
 */
export interface IShoppingList {
    categories: Map<string, IShoppingListCategory>
}

/**
 * category in shopping list with its associated foods
 */
export interface IShoppingListCategory {
    name: string,
    foods: Map<number, IShoppingListFood>,
}

/**
 * food in shopping list with its associated entries
 */
export interface IShoppingListFood {
    food: Food,
    entries: Map<number, ShoppingListEntry>
}

export type ShoppingLineAmount = {
    key: string,
    amount: number,
    unit: Unit,
    checked: boolean,
    delayed: boolean,
}

/**
 * flat representation of a shopping list entry used for exports
 */
export interface IShoppingExportEntry {
    amount: number,
    unit: string,
    food: string,
}

/**
 * data holder for sync queue items containing lists of ShoppingListEntry id's
 */
export interface IShoppingSyncQueueEntry {
    ids: number[],
    checked: boolean,
    status: 'waiting' | 'syncing' | 'syncing_failed_before' | 'waiting_failed_before',
}

/**
 * stats object calculated for the main structure and all subcategories
 */
export type ShoppingListStats = {
    countChecked: number,
    countUnchecked: number,
    countCheckedFood: number,
    countUncheckedFood: number,
    countUncheckedDelayed: number,
}

/**
 * different history entries used by history/undo functions to determine what to do
 * CREATED: ShoppingListEntry was created
 * CHECKED: ShoppingListEntry was checked
 * UNCHECKED: ShoppingListEntry check was removed
 * DELAY: ShoppingListEntry was postponed/delayed
 * UNDELAY: ShoppingListEntry delay was removed
 */
export type ShoppingOperationHistoryType = 'CHECKED' | 'UNCHECKED' | 'DELAY' | 'UNDELAY' | 'IGNORE' | 'UNIGNORE' | 'CREATE' | 'DESTROY' | 'SCALE' | 'LISTS' | 'LISTS_SET' | 'CATEGORY' | 'PANTRY_ADD'

/**
 * history types that are only a note in the history: listed, but there is nothing to undo
 * PANTRY_ADD: foods were added to the pantry (undo never removes inventory)
 */
export const NOT_UNDOABLE_HISTORY_TYPES: ShoppingOperationHistoryType[] = ['PANTRY_ADD']

/**
 * history event consisting of a type and affected entries
 * SCALE also keeps the amounts the entries had before, so undoing restores them exactly instead of dividing back
 * LISTS keeps, per list, the entries that actually gained it (entries already on it keep it when undone)
 * CATEGORY keeps each food's category from before the change
 * notes (PANTRY_ADD) carry only a count
 */
export type ShoppingOperationHistoryEntry = {
    type: ShoppingOperationHistoryType,
    entries: ShoppingListEntry[],
    amounts?: number[],
    lists?: { list: ShoppingList, entries: ShoppingListEntry[] }[],
    previousLists?: { entry: ShoppingListEntry, lists: ShoppingList[] }[],
    categories?: { food: FoodShopping, previous: SupermarketCategory | null | undefined }[],
    count?: number,
}

export type ShoppingDialogRecipe = {
    recipe: Recipe
    entries: ShoppingDialogRecipeEntry[]
}

export type ShoppingDialogRecipeEntry = {
    amount: number,
    unit: Unit|null,
    food: Food|null,
    ingredient: Ingredient|null,
    checked: boolean,
    // the fraction of the sub-recipe a step uses (its step_recipe_scale), 1 for the recipe's own ingredients
    scale?: number,
    // the id of the sub-recipe whose prep entry these ingredients belong to (set when opened from the meal plan), so they are scaled to it and listed apart
    prepFor?: number,
    // set only in RecipeShoppingPreview's "live" mode - the id of the real ShoppingListEntry
    // this row currently corresponds to, undefined while unchecked/staged.
    entryId?: number,
}