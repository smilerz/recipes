<template>
    <!-- the cue that a dish needs attention: a sub-recipe nobody planned, or food it is missing. A button that says what when it is pressed, since a phone has no hover;
         it sits in rows and cards that open something when tapped, so pressing it must not reach them -->
    <v-btn icon variant="text" size="x-small" density="comfortable" :aria-label="lines.map(line => line.text).join('. ')" @click.stop @keydown.enter.stop>
        <v-icon icon="fa-solid fa-triangle-exclamation" color="warning" size="small"></v-icon>
        <v-menu activator="parent">
            <v-card class="pa-2 text-body-medium" data-test="prep-gap-text">
                <div v-for="line in lines" :key="line.kind" class="d-flex align-center" data-test="prep-gap-line">
                    <span class="flex-grow-1 me-3">{{ line.text }}</span>
                    <!-- one plus plans every sub-recipe on the line -->
                    <v-btn v-if="line.kind === 'names' && canPlan" icon="$create" color="success" variant="text" size="small" :loading="busy === 'plan'" :disabled="busy !== ''"
                           :aria-label="$t('PlanPrep')" :title="$t('PlanPrep')" data-test="prep-plan" @click.stop="planPrep">
                    </v-btn>
                    <!-- one pair of buttons acts on every food on the line -->
                    <template v-if="line.kind === 'missing' && canAct">
                        <v-icon v-if="onList" icon="fa-solid fa-check" color="success" size="small" class="mx-2" :aria-label="$t('OnShoppingList')" data-test="missing-on-list"></v-icon>
                        <v-btn v-else icon="$shopping" color="success" variant="text" size="small" :loading="busy === 'shop'" :disabled="busy !== ''"
                               :aria-label="$t('Add_to_Shopping')" :title="$t('Add_to_Shopping')" data-test="missing-shop" @click.stop="addToShopping">
                        </v-btn>
                        <v-btn icon="$pantry" color="success" variant="text" size="small" :loading="busy === 'have'" :disabled="busy !== ''"
                               :aria-label="$t('MarkOnHand')" :title="$t('MarkOnHand')" data-test="missing-have" @click.stop="markOnHand">
                        </v-btn>
                    </template>
                </div>
            </v-card>
        </v-menu>
    </v-btn>
</template>

<script setup lang="ts">
import {computed, PropType, ref} from "vue";
import {useI18n} from "vue-i18n";
import {ApiApi, type MealPlan, type RecipeOverview} from "@/openapi";
import {useShoppingActions} from "@/composables/useShoppingActions";
import {useMealPlanStore} from "@/stores/MealPlanStore";
import {type PrepSub, prepNote, prepServings} from "@/utils/mealplan_prep";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";

const props = defineProps({
    // the sub-recipes that are not planned, by name
    names: {type: Array as PropType<string[]>, default: () => []},
    // the foods the dish is missing, by name, and the same foods by id in the same order (the buttons need them)
    missing: {type: Array as PropType<string[]>, default: () => []},
    missingIds: {type: Array as PropType<number[]>, default: () => []},
    // the sub-recipes that are not planned, and the dish they are for: the plus plans them on the dish's day
    subs: {type: Array as PropType<PrepSub[]>, default: () => []},
    plan: {type: Object as PropType<MealPlan | undefined>, default: undefined},
})

const {t} = useI18n()

const lines = computed(() => [
    ...(props.names.length ? [{kind: 'names', text: t('PrepNotPlanned', {names: props.names.join(', ')})}] : []),
    ...(props.missing.length ? [{kind: 'missing', text: t('MissingFoods', {names: props.missing.join(', ')})}] : []),
])

const canAct = computed(() => props.missingIds.length > 0 && props.missingIds.length === props.missing.length)
const canPlan = computed(() => props.subs.length > 0 && props.plan != undefined)
const busy = ref<'' | 'shop' | 'have' | 'plan'>('')
const onList = ref(false)

/** the cart: every food on the line goes on the shopping list, unless it is already there. The line stays: it is still missing until it is bought. */
async function addToShopping() {
    busy.value = 'shop'
    try {
        const {addToShoppingIfNotListed} = useShoppingActions()
        for (const [index, id] of props.missingIds.entries()) await addToShoppingIfNotListed({id, name: props.missing[index]})
        onList.value = true
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    } finally {
        busy.value = ''
    }
}

/** the jar: the foods are in the pantry, one lot each, and the dish is asked about again so the line goes */
async function markOnHand() {
    busy.value = 'have'
    try {
        await new ApiApi().apiInventoryEntryStockUpCreate({stockUp: {items: props.missingIds.map(food => ({food, amount: 1}))}})
        await useMealPlanStore().refreshPrepGaps()
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    } finally {
        busy.value = ''
    }
}

/**
 * the plus: each sub-recipe is planned on the dish's day and meal type, for the servings the prep section would use, with a
 * note that says which dish it is for. The dish is asked about again so the line goes.
 */
async function planPrep() {
    const dish = props.plan!
    busy.value = 'plan'
    try {
        const api = new ApiApi()
        const made: MealPlan[] = []
        for (const sub of props.subs) {
            // the related list does not carry servings, so ask for the sub-recipe as the prep section does
            const servings = (await api.apiRecipeRetrieve({id: sub.id})).servings
            made.push(await api.apiMealPlanCreate({
                mealPlan: {
                    recipe: {id: sub.id, name: sub.name} as unknown as RecipeOverview,
                    servings: prepServings({subServings: servings, dishServings: dish.servings, dishRecipeServings: dish.recipe?.servings}),
                    fromDate: dish.fromDate,
                    toDate: dish.fromDate,
                    mealType: dish.mealType,
                    note: prepNote(dish.recipe?.name ?? dish.title ?? "", dish.fromDate),
                    // never the server's silent add
                    addshopping: false,
                },
            }))
        }
        const store = useMealPlanStore()
        store.upsertRecipePlans(made)
        store.invalidateCache()
        await store.refreshPrepGaps()
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    } finally {
        busy.value = ''
    }
}
</script>
