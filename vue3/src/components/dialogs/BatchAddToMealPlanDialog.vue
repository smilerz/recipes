<template>
    <batch-action-dialog v-model="dialog" :dirty="dirty" max-width="400px" :title="$t('Add_to_Plan')" :submit="addToMealPlan" :submit-label="$t('Add')" submit-color="success" submit-icon="$create"
                         :submit-disabled="!date || !mealType" :success-message="PreparedMessage.CREATE_SUCCESS" :error-type="ErrorMessageType.CREATE_ERROR" @change="emit('change')">
        <p>{{ $t('BatchAddToMealPlanSummary', {count: props.items.length}) }}</p>
        <date-input v-model="date" :label="$t('Date')" prepend-icon="" prepend-inner-icon="$calendar" hide-details></date-input>
        <model-select model="MealType" :label="$t('Meal_Type')" allow-create v-model="mealType"></model-select>
    </batch-action-dialog>
</template>

<script setup lang="ts">
import {PropType, ref, watch} from 'vue'
import DateInput from '@/components/inputs/DateInput.vue'
import {ApiApi, MealPlan, MealType, RecipeOverview} from '@/openapi'
import {ErrorMessageType, PreparedMessage} from '@/stores/MessageStore'
import {useMealPlanStore} from '@/stores/MealPlanStore'
import BatchActionDialog from '@/components/dialogs/BatchActionDialog.vue'
import {useUnsavedInput} from '@/composables/useUnsavedInput'
import ModelSelect from '@/components/inputs/ModelSelect.vue'

const props = defineProps({
    items: {type: Array as PropType<Array<RecipeOverview>>, required: true},
})

const emit = defineEmits(['change'])

const dialog = defineModel<boolean>({default: false})
const date = ref<Date | null>(null)
const mealType = ref<MealType | null>(null)

const {dirty} = useUnsavedInput(dialog, () => ({date: date.value, mealType: mealType.value?.id}))

/** reset so re-opening the dialog on a new selection doesn't carry a stale date/meal type */
watch(dialog, (newValue, oldValue) => {
    if (!oldValue && newValue) {
        date.value = null
        mealType.value = null
    }
})

/** applies the chosen meal type's configured time-of-day to the chosen date, matching
 *  MealPlanEditor's own date+mealType time-sync behavior - defaults to noon if the meal
 *  type has no configured time. */
function buildDateTime(): Date {
    const dt = new Date(date.value!)
    if (mealType.value?.time) {
        const [hours, minutes] = mealType.value.time.substring(0, 5).split(':').map(Number)
        dt.setHours(hours, minutes, 0, 0)
    } else {
        dt.setHours(12, 0, 0, 0)
    }
    return dt
}

function addToMealPlan() {
    const api = new ApiApi()
    const fromDate = buildDateTime()

    return Promise.all(props.items.map(recipe => api.apiMealPlanCreate({
        mealPlan: {
            recipe: recipe,
            mealType: mealType.value as MealType,
            fromDate: fromDate,
            toDate: fromDate,
            servings: recipe.servings ?? 1,
        } as unknown as MealPlan,
    }))).finally(() => useMealPlanStore().invalidateCache()) // the days the store keeps do not hold these entries: the next visit asks again
}
</script>
