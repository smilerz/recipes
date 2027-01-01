<template>
    <!-- the cue that a dish needs attention: a sub-recipe nobody planned, or food it is missing. A button that says what when it is pressed, since a phone has no hover;
         it sits in rows and cards that open something when tapped, so pressing it must not reach them -->
    <v-btn icon variant="text" size="x-small" density="comfortable" :aria-label="lines.map(line => line.text).join('. ')" @click.stop @keydown.enter.stop>
        <v-icon icon="fa-solid fa-triangle-exclamation" color="warning" size="small"></v-icon>
        <!-- the scrim is invisible: a click outside closes the warning and stops there, it does not also press what is under it -->
        <v-menu activator="parent" v-model="menuOpen" scrim="transparent">
            <v-card class="pa-2 text-body-medium" data-test="prep-gap-text">
                <div v-for="line in lines" :key="line.kind" class="d-flex align-center" data-test="prep-gap-line">
                    <span class="flex-grow-1 me-3">{{ line.text }}</span>
                    <!-- a food that can be made has three actions: buy it instead (the cart: the dish's shopping dialog), say it is in the pantry (the jar),
                         or make it (the calendar: every sub-recipe on the line, each in the meal plan editor) -->
                    <v-btn v-if="line.kind === 'names' && canPlan && plan?.recipe" icon="$shopping" color="success" variant="text" size="small"
                           :aria-label="$t('Add_to_Shopping')" :title="$t('Add_to_Shopping')" data-test="prep-shop" @click.stop="openShopping">
                    </v-btn>

                    <!-- a sub-recipe whose food is in the pantry needs no prep: the jar stocks the food of each, in the pantry dialog -->
                    <v-btn v-if="line.kind === 'names' && canPlan" icon="$pantry" color="success" variant="text" size="small" :loading="stockingSubs" :disabled="stockingSubs"
                           :aria-label="$t('Add_to_Pantry')" :title="$t('Add_to_Pantry')" data-test="prep-have" @click.stop="markSubsOnHand">
                    </v-btn>
                    <v-btn v-if="line.kind === 'names' && canPlan" icon="$mealplan" color="success" variant="text" size="small" :loading="planning" :disabled="planning"
                           :aria-label="$t('Add_to_Plan')" :title="$t('Add_to_Plan')" data-test="prep-plan" @click.stop="planPrep">
                    </v-btn>
                    <!-- the cart and the jar open the app's own dialogs; the jar goes through every food on the line -->
                    <template v-if="line.kind === 'missing' && canAct">
                        <v-icon v-if="onList" icon="fa-solid fa-check" color="success" size="small" class="mx-2" :aria-label="$t('OnShoppingList')" data-test="missing-on-list"></v-icon>
                        <v-btn v-else-if="plan?.recipe" icon="$shopping" color="success" variant="text" size="small"
                               :aria-label="$t('Add_to_Shopping')" :title="$t('Add_to_Shopping')" data-test="missing-shop" @click.stop="openShopping">
                        </v-btn>
                        <v-btn icon="$pantry" color="success" variant="text" size="small" :loading="stocking" :disabled="stocking"
                               :aria-label="$t('Add_to_Pantry')" :title="$t('Add_to_Pantry')" data-test="missing-have" @click.stop="markOnHand">
                        </v-btn>
                    </template>
                </div>
            </v-card>
        </v-menu>
        <!-- the dialogs belong to the warning, not to the menu, so closing the menu does not close them -->
        <add-to-shopping-dialog v-if="plan?.recipe" v-model="shopDialog" :recipe="plan.recipe" :meal-plan="plan" @created="onList = true"></add-to-shopping-dialog>
        <inventory-quick-add-dialog ref="inventoryDialog"></inventory-quick-add-dialog>
        <model-edit-dialog v-if="planDefaults" :key="planDefaults.recipe.id" model="MealPlan" v-model="planDialog" :item-defaults="planDefaults" @create="onPlanCreated"></model-edit-dialog>
    </v-btn>
</template>

<script setup lang="ts">
import {computed, PropType, ref, watch} from "vue";
import {useI18n} from "vue-i18n";
import {type MealPlan} from "@/openapi";
import {api} from "@/api/client";
import AddToShoppingDialog from "@/components/dialogs/AddToShoppingDialog.vue";
import InventoryQuickAddDialog from "@/components/dialogs/InventoryQuickAddDialog.vue";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import {type InventoryQuickAddDialogInstance, useInventoryActions} from "@/composables/useInventoryActions";
import {useMealPlanStore} from "@/stores/MealPlanStore";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import {type PrepSub, prepNote, prepServings} from "@/utils/mealplan_prep";

const props = defineProps({
    // the sub-recipes that are not planned, by name
    names: {type: Array as PropType<string[]>, default: () => []},
    // the foods the dish is missing, by name, and the same foods by id in the same order (the buttons need them)
    missing: {type: Array as PropType<string[]>, default: () => []},
    missingIds: {type: Array as PropType<number[]>, default: () => []},
    // the sub-recipes that are not planned, and the dish they and the foods are for
    subs: {type: Array as PropType<PrepSub[]>, default: () => []},
    plan: {type: Object as PropType<MealPlan | undefined>, default: undefined},
})

const {t} = useI18n()

const lines = computed(() => [
    ...(props.names.length ? [{kind: 'names', text: t('PrepNotPlanned', {names: props.names.join(', ')})}] : []),
    ...(props.missing.length ? [{kind: 'missing', text: t('MissingFoods', {names: props.missing.join(', ')})}] : []),
])

const menuOpen = ref(false)
const canPlan = computed(() => props.subs.length > 0 && props.plan != undefined)
const canAct = computed(() => props.missingIds.length > 0 && props.missingIds.length === props.missing.length)

// ---- the cart: the dish's own shopping dialog. The line stays: the foods are still missing until they are bought.
const shopDialog = ref(false)
const onList = ref(false)

function openShopping() {
    menuOpen.value = false
    shopDialog.value = true
}

// ---- the jar: the pantry dialog for each food on the line, one after the other; cancelling one stops there
const inventoryDialog = ref<InstanceType<typeof InventoryQuickAddDialog> | null>(null)
const stocking = ref(false)

async function markOnHand() {
    menuOpen.value = false
    stocking.value = true
    let added = 0
    try {
        const {quickAddToInventory} = useInventoryActions()
        for (const [index, id] of props.missingIds.entries()) {
            if (!await quickAddToInventory({id, name: props.missing[index]}, inventoryDialog.value as unknown as InventoryQuickAddDialogInstance, t)) break
            added++
        }
        if (added) await useMealPlanStore().refreshPrepGaps()  // so the line goes
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    } finally {
        stocking.value = false
    }
}

// ---- the jar on the line about sub-recipes: the pantry dialog for the food of each sub-recipe, one after the other; cancelling one stops there
const stockingSubs = ref(false)

async function markSubsOnHand() {
    menuOpen.value = false
    stockingSubs.value = true
    let added = 0
    try {
        const {quickAddToInventory} = useInventoryActions()
        for (const sub of props.subs) {
            const food = (await api().apiFoodList({recipe: sub.id, pageSize: 1})).results[0]
            if (!food) {
                useMessageStore().addError(ErrorMessageType.FETCH_ERROR, new Error(t('PrepNoFoodToStock', {name: sub.name})))
                continue
            }
            if (!await quickAddToInventory({id: food.id!, name: food.name}, inventoryDialog.value as unknown as InventoryQuickAddDialogInstance, t)) break
            added++
        }
        if (added) await useMealPlanStore().refreshPrepGaps()  // so the line goes
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    } finally {
        stockingSubs.value = false
    }
}

// ---- the plus: the meal plan editor for each sub-recipe, prefilled as the prep section would plan it (the dish's day and
// meal type, the sub-recipe's servings scaled by the dish, a note naming the dish). Saving one opens the next; dismissing stops.
const planDialog = ref(false)
const planDefaults = ref<Record<string, any> | null>(null)
const planning = ref(false)
let queue: PrepSub[] = []
let savedHere = false      // the editor just saved an entry (it closes right after)
let savedAny = false       // something was planned in this walk, so the dish needs asking about again

async function planPrep() {
    menuOpen.value = false
    queue = [...props.subs]
    savedAny = false
    savedHere = false
    await planNext()
}

async function planNext() {
    const dish = props.plan!
    const sub = queue.shift()
    if (!sub) return finishPlanning()
    planning.value = true
    try {
        // the related list does not carry servings, so ask for the sub-recipe as the prep section does
        const recipe = await api().apiRecipeRetrieve({id: sub.id})
        planDefaults.value = {
            recipe,
            servings: prepServings({subServings: recipe.servings, dishServings: dish.servings, dishRecipeServings: dish.recipe?.servings}),
            fromDate: dish.fromDate,
            toDate: dish.fromDate,
            mealType: dish.mealType,
            note: prepNote(dish.recipe?.name ?? dish.title ?? "", dish.fromDate),
        }
        planDialog.value = true
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        await finishPlanning()
    }
}

function onPlanCreated(created: MealPlan) {
    savedHere = true
    savedAny = true
    const store = useMealPlanStore()
    store.upsertRecipePlans([created])
    if (created.id != undefined) store.plans.set(created.id, created)
}

watch(planDialog, async open => {
    if (open) return
    if (savedHere) {
        savedHere = false
        await planNext()
    } else {
        queue = []
        await finishPlanning()
    }
})

async function finishPlanning() {
    planning.value = false
    planDefaults.value = null
    if (savedAny) await useMealPlanStore().refreshPrepGaps()  // so the line goes
    savedAny = false
}
</script>
