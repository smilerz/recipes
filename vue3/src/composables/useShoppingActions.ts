import type {ActionConfirmEntry} from '@/components/dialogs/ActionConfirmDialog.vue'
import type {ActionConfirmDialogInstance, FoodRef, TranslateFunc} from '@/composables/modellist/types'
import {type FoodShopping, type Unit} from '@/openapi'
import {api} from '@/api/client'
import {amountWithUnit} from '@/utils/pantry_utils'
import {confirmRemoveEntries} from '@/composables/confirmRemoveEntries'


export function useShoppingActions() {
    /**
     * Add a food to the shopping list.
     * Returns true on success.
     */
    async function addToShopping(food: FoodRef, amount: number = 1, unit?: Unit | null): Promise<boolean> {
        await api().apiShoppingListEntryCreate({
            shoppingListEntry: {
                food: {id: food.id, name: food.name} as FoodShopping,
                amount,
                unit: unit ?? undefined,
            },
        })
        return true
    }

    /**
     * Remove a food from the shopping list with selectable confirmation dialog.
     * Shows unchecked entries with checkboxes, deletes selected on confirm.
     * Returns true once at least one of the selected entries is deleted.
     */
    async function removeFromShopping(food: FoodRef, confirmDialog: ActionConfirmDialogInstance, t: TranslateFunc): Promise<boolean> {
        const removal = await confirmRemoveEntries(confirmDialog, t, {
            message: t('RemoveFromShoppingConfirm', {name: food.name}),
            icon: 'fa-solid fa-cart-shopping',
            load: async () => {
                const result = await api().apiShoppingListEntryList({food: food.id, pageSize: 100})
                // API default returns unchecked + recently-checked; only show unchecked for removal
                return (result.results ?? []).filter(e => !e.checked).map((e: any) => {
                    const text = amountWithUnit(e) || t('Shopping')
                    const subtextParts: string[] = []
                    const recipeName = e.listRecipeData?.recipeData?.name
                    if (recipeName) subtextParts.push(recipeName)
                    if (e.createdBy?.displayName || e.createdBy?.username) {
                        subtextParts.push(e.createdBy.displayName || e.createdBy.username)
                    }
                    if (e.createdAt) subtextParts.push(new Date(e.createdAt).toLocaleString())
                    return {id: e.id, text, subtext: subtextParts.join(' · ') || undefined, icon: 'fa-solid fa-cart-shopping'} as ActionConfirmEntry
                })
            },
            destroy: id => api().apiShoppingListEntryDestroy({id}),
        })
        return removal != null && removal.selected > removal.failed
    }

    /**
     * Check if a food still has unchecked shopping entries.
     */
    async function checkShoppingStatus(foodId: number): Promise<boolean> {
        try {
            const result = await api().apiShoppingListEntryList({food: foodId, checked: false, pageSize: 1})
            return (result.count ?? 0) > 0
        } catch {
            return false
        }
    }

    /**
     * Add a food to the shopping list unless it is already on it (creating an entry never dedupes
     * server-side). Returns true when added, false when it was already listed.
     */
    async function addToShoppingIfNotListed(food: FoodRef, amount: number = 1, unit?: Unit | null): Promise<boolean> {
        if (await checkShoppingStatus(food.id)) return false
        return addToShopping(food, amount, unit)
    }

    return {addToShopping, addToShoppingIfNotListed, removeFromShopping, checkShoppingStatus}
}
