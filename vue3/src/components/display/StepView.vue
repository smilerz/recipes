<template>
    <v-card>
        <v-card-title>
            <v-row>
                <v-col>
                    <span v-if="step.name">{{ step.name }}</span>
                    <span v-else>{{ $t('Step') }} {{ props.stepNumber }}</span>
                </v-col>
                <v-col class="text-right">
                    <v-btn-group density="compact" variant="tonal" class="d-print-none">
                        <v-btn size="small" color="info" v-if="step.time != undefined && step.time > 0" @click="timerRunning = true"><i
                            class="fas fa-stopwatch mr-1 fa-fw"></i> {{ step.time }}
                        </v-btn>
                        <v-btn size="small" color="primary" v-if="hasDetails" @click="stepChecked = !stepChecked"><i class="fas fa-fw"
                                                                                                                     :class="{'fa-check': !stepChecked, 'fa-times': stepChecked}"></i>
                        </v-btn>
                    </v-btn-group>
                </v-col>
            </v-row>
        </v-card-title>
        <template v-if="!stepChecked">
            <timer :seconds="step.time != undefined ? step.time*60 : 0" @stop="timerRunning = false" v-if="timerRunning"></timer>
            <v-card-text v-if="step.ingredients.length > 0 || step.instruction != ''">
                <v-row>
                    <v-col class="step-ingredients" :cols="(useUserPreferenceStore().isPrintMode) ? 6 : 12" md="6" v-if="hasIngredientsTable">
                        <ingredients-table v-model="step.ingredients" :ingredient-factor="ingredientFactor"
                                           :show-actions="showStepActions"
                                           :show-checkbox="useUserPreferenceStore().deviceSettings.recipe_stepShowCheckboxes"
                                           @scale="(factor: number) => emit('scale', factor)"></ingredients-table>
                    </v-col>
                    <v-col :cols="(useUserPreferenceStore().isPrintMode) ? 6 : 12" :md="instructionsColumn.md" :offset-md="instructionsColumn.offset" class="markdown-body">
                        <instructions :instructions_html="step.instructionsMarkdown" :ingredient_factor="ingredientFactor"
                                      v-if="step.instructionsMarkdown != undefined"></instructions>
                        <!-- sub recipes dont have a correct schema, thus they use different variable naming -->
                        <instructions :instructions_html="(step as any).instructions_markdown" :ingredient_factor="ingredientFactor" v-else></instructions>
                    </v-col>
                </v-row>
            </v-card-text>

            <template v-if="step.stepRecipe">
                <v-card class="ma-2 border-md">
                    <v-card-title class="d-flex align-center">
                        <v-icon icon="$recipes"></v-icon>
                        {{ step.stepRecipeData.name }}
                        <v-btn :aria-label="$t('Open')" :title="$t('Open')" icon="fa-solid fa-up-right-from-square" size="x-small" :to="{name: 'RecipeViewPage', params: {id: step.stepRecipeData.id}}" target="_blank" variant="plain"></v-btn>
                        <!-- how much of the recipe this step uses: a chip that opens the same small dialog as the servings; changing it lasts while the page is open (nothing is saved) -->
                        <v-chip class="ms-auto" size="small" variant="tonal" rounded="sm" data-test="step-recipe-scale" :aria-label="$t('StepRecipeScale')">
                            {{ $t('Scale') }}: {{ scaleLabel }}
                            <number-scaler-dialog :number="stepScale" :title="$t('StepRecipeScale')" :text="$t('StepRecipeScaleHelp', {n: recipeOwnScale})"
                                                  @confirm="setScale"></number-scaler-dialog>
                        </v-chip>
                    </v-card-title>
                    <v-card-text class="mt-1" v-for="(subRecipeStep, subRecipeStepIndex) in step.stepRecipeData.steps" :key="subRecipeStep.id">
                        <step-view v-model="step.stepRecipeData.steps[subRecipeStepIndex]" :step-number="Number(subRecipeStepIndex)+1" :ingredientFactor="embeddedFactor"></step-view>
                    </v-card-text>
                </v-card>
            </template>
            <template v-if="step.file">
                <v-img :src="step.file.preview" v-if="step.file.preview"></v-img>
                <a :href="step.file.fileDownload" v-else>{{ $t('Download') }}</a>
            </template>
        </template>

    </v-card>
</template>

<script setup lang="ts">
import {computed, ref} from 'vue'
import IngredientsTable from "@/components/display/IngredientsTable.vue";
import {Step} from "@/openapi";

import Instructions from "@/components/display/Instructions.vue";
import Timer from "@/components/display/Timer.vue";
import NumberScalerDialog from "@/components/inputs/NumberScalerDialog.vue";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";

const emit = defineEmits(['scale'])

const step = defineModel<Step>({required: true})

const props = defineProps({
    stepNumber: {
        type: Number,
        required: false,
        default: 1
    },
    ingredientFactor: {
        type: Number,
        required: true,
    },
})

// an embedded recipe is shown at the fraction of it the step uses, on top of the recipe's own servings factor
const embeddedFactor = computed(() => props.ingredientFactor * Number(step.value.stepRecipeScale ?? 1))

// the fraction as the recipe has it, so it can be put back; the page can change it for the time it is open
const recipeOwnScale = Number(step.value.stepRecipeScale ?? 1)
const stepScale = computed(() => Number(step.value.stepRecipeScale ?? 1))
const scaleLabel = computed(() => +stepScale.value.toFixed(2))

function setScale(scale: number) {
    if (scale > 0) step.value = {...step.value, stepRecipeScale: scale}
}

const showStepActions = computed(() => useUserPreferenceStore().deviceSettings.recipe_stepShowActions)

// sub recipes dont have a correct schema, thus the second name
const hasIngredientsTable = computed(() => step.value.ingredients.length > 0 && (step.value.showIngredientsTable || (step.value as any).show_ingredients_table))

// beside a table, and in print, the instructions take half; alone they follow the device's choice
const instructionsColumn = computed(() => {
    const store = useUserPreferenceStore()
    if (hasIngredientsTable.value || store.isPrintMode) return {md: 6}
    return store.deviceSettings.recipe_stepNoIngredientsLayout === 'right' ? {md: 6, offset: 6} : {md: 12}
})

const timerRunning = ref(false)
const stepChecked = ref(false)

const hasDetails = computed(() => {
    return step.value.ingredients.length > 0 || (step.value.instruction != undefined && step.value.instruction.length > 0) || step.value.stepRecipeData != undefined || step.value.file != undefined
})

</script>

<style scoped>

</style>