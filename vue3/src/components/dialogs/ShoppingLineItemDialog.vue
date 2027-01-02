<template>
    <dialog-shell v-model="showDialog" :dirty="false" :fullscreen="mobile" max-width="500px" :title="shoppingListFood.food.name">
        <v-label>{{ $t('Choose_Category') }}</v-label>
        <model-select model="SupermarketCategory" :model-value="category" @update:modelValue="categoryUpdate" allow-create></model-select>

        <v-label>{{ $t('List') }}</v-label>
        <model-select model="ShoppingList" :model-value="lists" @update:modelValue="shoppingListUpdate" mode="tags" allow-create></model-select>

        <v-row>
            <v-col class="pr-0">
                <v-btn height="80px" color="info" density="compact" size="small" block stacked
                       @click="useShoppingStore().delayEntries(entriesList, !isShoppingLineDelayed, true); showDialog=false">
                    <i class="fa-solid fa-clock-rotate-left fa-2x mb-2"></i>
                    <span v-if="!isShoppingLineDelayed">{{ $t('ShopLater') }}</span>
                    <span v-if="isShoppingLineDelayed">{{ $t('ShopNow') }}</span>

                </v-btn>
            </v-col>
            <v-col>
                <v-btn height="80px" color="secondary" density="compact" size="small" block stacked
                       @click="useShoppingStore().setFoodIgnoredState(entriesList,true, true);  showDialog = false">
                    <i class="fa-solid fa-eye-slash fa-2x mb-2"></i>
                    {{ $t('Ignore_Shopping') }}
                </v-btn>
            </v-col>
        </v-row>
        <v-row>
            <v-col class="pr-0 pt-0">
                <v-btn height="80px" color="primary" density="compact" size="small"
                       :to="{name: 'ModelEditPage', params: {model: 'Food', id: shoppingListFood?.food.id!}}" target="_blank" block stacked>
                    <i class="fa-solid fa-carrot fa-2x mb-2"></i>
                    {{ $t('Edit') }}
                </v-btn>
            </v-col>
            <v-col class="pt-0">
                <v-btn height="80px" color="error" density="compact" size="small" @click="deleteAllEntries()" block stacked>
                    <v-icon icon="$delete" size="x-large" class="mb-2"></v-icon>
                    {{ $t('Delete_All') }}
                </v-btn>
            </v-col>
        </v-row>

        <!-- (not a float: a float beside the list narrows the entries under it) -->
        <div class="mt-2 d-flex align-center justify-space-between">
            <v-label class="mt-3">{{ $t('Entries') }}</v-label>
            <v-btn color="success" :aria-label="$t('Add')" :title="$t('Add')" @click="addEntryForFood()">
                <v-icon icon="$create"></v-icon>
            </v-btn>
        </div>
        <v-list density="compact">
            <template v-for="[i, e] in shoppingListFood.entries" :key="e.id">
                <v-list-item border class="mt-1">
                    <v-list-item-title>
                        <b>
                            <span v-if="e.amount != 0">{{ $n(e.amount) }}&nbsp;</span>
                            <span v-if="e.unit">{{ e.unit.name }}&nbsp;</span>
                        </b>
                        <span v-if="e.food">
                            {{ e.food.name }}
                        </span>
                    </v-list-item-title>
                    <v-list-item-subtitle v-if="e.completedAt">
                        <v-icon icon="fa-solid fa-check" size="small" color="success"></v-icon>
                        {{ $t('Completed') }} {{ DateTime.fromJSDate(e.completedAt).toLocaleString(DateTime.DATETIME_SHORT) }}
                    </v-list-item-subtitle>
                    <v-list-item-subtitle v-if="e.listRecipe && e.listRecipeData.recipe">
                        {{ e.listRecipeData.servings }} x {{ e.listRecipeData.recipeData.name }}
                    </v-list-item-subtitle>
                    <v-list-item-subtitle v-if="e.listRecipe && e.listRecipeData.mealplan">
                        {{ e.listRecipeData.mealPlanData.mealType.name }} {{ DateTime.fromJSDate(e.listRecipeData.mealPlanData.fromDate).toLocaleString(DateTime.DATE_SHORT) }}
                    </v-list-item-subtitle>
                    <v-list-item-subtitle>
                        {{ e.createdBy.displayName }} - {{ DateTime.fromJSDate(e.createdAt).toLocaleString(DateTime.DATETIME_SHORT) }}
                    </v-list-item-subtitle>
                    <v-list-item-subtitle v-if="isDelayed(e)" class="text-info font-weight-bold">
                        {{ $t('PostponedUntil') }} {{ DateTime.fromJSDate(e.delayUntil!).toLocaleString(DateTime.DATETIME_SHORT) }}
                    </v-list-item-subtitle>
                    <v-list-item-subtitle v-if="(e.shoppingLists?.length ?? 0) > 0" class="text-info font-weight-bold">
                        <shopping-lists-bar :shopping-lists="e.shoppingLists"></shopping-lists-bar>
                    </v-list-item-subtitle>

                    <div class="d-flex flex-wrap align-center ga-2 mt-1">
                        <!-- the amount, scaled with the shared field: ÷, −, +, × (an entry from a recipe's ingredient is not changed here) -->
                        <scalable-number-input v-if="!e.ingredient" v-model="e.amount" density="compact" hide-details class="line-item-amount"
                                               @update:model-value="updateEntryAmount(e)"></scalable-number-input>
                    <v-btn-group divided border>
                        <v-btn :aria-label="$t('Edit')" :title="$t('Edit')" color="info" icon="$edit" v-if="!e.ingredient">
                            <v-icon icon="$edit"></v-icon>
                            <model-edit-dialog model="ShoppingListEntry" :item="e"
                                               @delete="useShoppingStore().entries.delete(e.id!); shoppingListFood.entries.delete(e.id!)"
                                               @save="(args: ShoppingListEntry) => { useShoppingStore().entries.set(e.id!, args); shoppingListFood.entries.set(e.id!, args) }"></model-edit-dialog>
                        </v-btn>
                        <v-btn :aria-label="$t('Recipe')" :title="$t('Recipe')" color="info" icon="$recipes" v-if="e.listRecipe && e.listRecipeData.recipe && e.ingredient"
                               :to="{name: 'RecipeViewPage', params: {id: e.listRecipeData.recipe}}">
                            <v-icon icon="$recipes"></v-icon>
                        </v-btn>
                        <v-btn :aria-label="$t('Delete')" :title="$t('Delete')" icon="" @click="useShoppingStore().deleteObject(e, true); shoppingListFood.entries.delete(e.id!)" color="error">
                            <v-icon icon="$delete"></v-icon>
                        </v-btn>
                    </v-btn-group>
                    </div>
                </v-list-item>
            </template>

        </v-list>

        <template #actions v-if="mobile">
            <v-btn @click="showDialog = false">{{ $t('Close') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import {computed, ref, watch} from "vue";
import {PatchedShoppingListEntry, ShoppingList, ShoppingListEntry, SupermarketCategory} from "@/openapi";
import {api} from "@/api/client";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import ScalableNumberInput from "@/components/inputs/ScalableNumberInput.vue";
import {IShoppingListFood} from "@/types/Shopping";
import DialogShell from '@/components/dialogs/DialogShell.vue'
import {DateTime} from "luxon";
import {useDisplay} from "vuetify";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import {useShoppingStore} from "@/stores/ShoppingStore";
import {isDelayed, isShoppingListFoodDelayed} from "@/utils/logic_utils";
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";
import ShoppingListsBar from "@/components/display/ShoppingListsBar.vue";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";

const {mobile} = useDisplay()

const showDialog = defineModel<boolean>()
const shoppingListFood = defineModel<IShoppingListFood>('shoppingListFood', {required: true})

const shoppingListUpdateLoading = ref(false)

/**
 * returns a flat list of entries for the given shopping list food
 */
const entriesList = computed(() => {
    let list = [] as ShoppingListEntry[]
    shoppingListFood.value.entries.forEach(e => {
        list.push(e)
    })
    return list
})

/**
 * checks all entries associated with shopping line, if any is delayed return true else false
 */
const isShoppingLineDelayed = computed(() => {
    return isShoppingListFoodDelayed(shoppingListFood.value)
})

// what the two selects show: the food's category and the lists any of its entries is on. Taken when the dialog opens or stands for another
// food, and then follows what is picked
const category = ref<SupermarketCategory | null | undefined>(null)
const lists = ref<ShoppingList[]>([])
watch([showDialog, () => shoppingListFood.value.food.id], () => {
    category.value = shoppingListFood.value.food.supermarketCategory
    const onLists = entriesList.value.flatMap(e => e.shoppingLists ?? [])
    lists.value = [...new Map(onLists.map(list => [list.id, list])).values()]
}, {immediate: true})

function categoryUpdate(picked: SupermarketCategory) {
    category.value = picked
    useShoppingStore().updateCategories([shoppingListFood.value], picked, true)
}

/**
 * change the shopping list for all entries
 * @param shoppingLists
 */
function shoppingListUpdate(shoppingLists: ShoppingList[]) {
    lists.value = shoppingLists
    const promises: Promise<any>[] = []
    shoppingListUpdateLoading.value = true

    // through the store, so the change is in the undo history
    promises.push(useShoppingStore().updateEntryShoppingLists(Array.from(shoppingListFood.value.entries.values()), shoppingLists, true))
    if (useUserPreferenceStore().userSettings.shoppingUpdateFoodLists){
        shoppingListFood.value.food.shoppingLists = shoppingLists
        // only the lists: the rest of the food here is the shopping list's copy of it, which may be out of date
        promises.push(api().apiFoodPartialUpdate({id: shoppingListFood.value.food.id!, patchedFood: {shoppingLists}}).then(r => {

        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        }))
    }

    Promise.all(promises).finally(() => shoppingListUpdateLoading.value = false)
}

/**
 * add new entry for currently selected food type
 */
function addEntryForFood() {
    useShoppingStore().createObject({
        food: shoppingListFood.value?.food,
        unit: null,
        amount: 1,
    } as unknown as ShoppingListEntry, false).then((r: ShoppingListEntry | undefined) => {
        if (r != undefined) {
            shoppingListFood.value?.entries.set(r.id!, r)
        }
    })
}

/**
 * delete all shopping list entries for the given shopping list food
 */
function deleteAllEntries() {
    showDialog.value = false
    shoppingListFood.value.entries.forEach(e => {
        useShoppingStore().deleteObject(e, true)
    })
}

// by entry id, the newest amount asked for; an entry is in here while a save of it is on its way, so quick clicks do not send saves that
// overtake each other. By id, because a sync can replace the entry object meanwhile
const wantedAmounts = new Map<number, number>()

/**
 * update the amount for the given shopping list entry in the database
 * one request at a time per entry; what was changed meanwhile is sent when it is done
 * @param entry
 */
async function updateEntryAmount(entry: ShoppingListEntry) {
    const id = entry.id!
    const busy = wantedAmounts.has(id)
    wantedAmounts.set(id, entry.amount)
    if (busy) return

    try {
        let sent: number
        do {
            sent = wantedAmounts.get(id)!
            await api().apiShoppingListEntryPartialUpdate({id, patchedShoppingListEntry: {amount: sent} as PatchedShoppingListEntry})
        } while (wantedAmounts.get(id) !== sent)
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        // show what the server has, not the change that was not saved
        await api().apiShoppingListEntryRetrieve({id}).then(r => (shoppingListFood.value.entries.get(id) ?? entry).amount = r.amount).catch(() => {})
    } finally {
        wantedAmounts.delete(id)
    }
}

</script>

<style scoped>
/* wide enough for the number between − and +; the buttons after it wrap below when the row is narrower */
.line-item-amount {
    flex: 0 0 300px;
}


</style>