<template>
    <!-- where this recipe is on the meal plan from today forward; nothing at all when it is not -->
    <div v-if="planned.length" data-test="recipe-planned">
        <v-chip variant="tonal" size="small" prepend-icon="$mealplan" class="cursor-pointer">
            {{ $t('PlannedDate', {date: shortDate(planned[0].fromDate)}) }}<template v-if="planned.length > 1"> · +{{ planned.length - 1 }}</template>
            <v-menu activator="parent" :close-on-content-click="false">
                <v-card min-width="260">
                    <v-list density="compact">
                        <v-list-item v-for="plan in planned" :key="plan.id!" data-test="recipe-planned-entry">
                            <v-list-item-title>{{ shortDate(plan.fromDate) }} · {{ $t('ServingsCount', {n: plan.servings}, plan.servings) }}</v-list-item-title>
                            <v-list-item-subtitle v-if="plan.note">{{ plan.note }}</v-list-item-subtitle>
                        </v-list-item>
                    </v-list>
                    <v-card-actions>
                        <v-btn prepend-icon="$create" class="text-none" data-test="recipe-planned-add" @click="addDialog = true">{{ $t('AddToPlan') }}</v-btn>
                    </v-card-actions>
                </v-card>
            </v-menu>
        </v-chip>

        <model-edit-dialog model="MealPlan" :item-defaults="{recipe: recipe, servings: recipe.servings}" :close-after-create="false" :close-after-save="false"
                           v-model="addDialog" @create="load"></model-edit-dialog>
    </div>
</template>

<script setup lang="ts">
import {computed, onMounted, PropType, ref, watch} from "vue";
import {DateTime} from "luxon";
import {MealPlan, Recipe, RecipeOverview} from "@/openapi";
import {api} from "@/api/client";
import {useApiRequest} from "@/composables/useApiRequest";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";

const props = defineProps({
    recipe: {type: Object as PropType<Recipe | RecipeOverview>, required: true},
})

// nothing here draws a failure, so a plan that is not found is reported too
const planRead = useApiRequest(async () => {
    if (props.recipe.id == undefined) return []
    const result = await api().apiMealPlanList({recipe: [String(props.recipe.id)], fromDate: DateTime.now().toISODate()!, pageSize: 50})
    return [...(result.results ?? [])].sort((a, b) => a.fromDate.getTime() - b.fromDate.getTime())
}, {report404: true})
/** the entries of this recipe from today on, soonest first; those read before stay while they are read again */
const planned = computed<MealPlan[]>(() => planRead.data ?? [])
const addDialog = ref(false)

function shortDate(date: Date): string {
    return DateTime.fromJSDate(date).toFormat('ccc M/d')
}

function load() {
    return planRead.run()
}

onMounted(load)
watch(() => props.recipe.id, () => {
    // the plan of the recipe before is not this one's
    planRead.data = undefined
    load()
})
</script>
