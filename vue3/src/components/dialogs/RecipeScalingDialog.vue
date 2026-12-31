<template>
    <number-scaler-dialog :number="props.number" :title="props.title" :text="props.text" @change="emit('change', $event)" @confirm="emit('confirm', $event)" @open="resetDiameter">
        <template #extra="{set}">
            <v-number-input v-if="props.recipe.diameter" class="mt-4" :label="$t('Diameter')" v-model="diameter" @update:modelValue="changeDiameter($event, set)">
                <template #append-inner>
                    <span class="pa-2">{{ props.recipe?.diameterText }}</span>
                </template>
            </v-number-input>
        </template>
        <template #actions-start="{set}">
            <v-btn color="warning" prepend-icon="$reset" @click="reset(set)">{{ $t('Reset') }}</v-btn>
        </template>
    </number-scaler-dialog>
</template>

<script setup lang="ts">

import {PropType, ref} from 'vue'
import {Recipe} from "@/openapi";
import NumberScalerDialog from "@/components/inputs/NumberScalerDialog.vue";

// the plain scaling dialog already checks the numbers it reports
const emit = defineEmits(['change', 'confirm'])

const props = defineProps({
    recipe: {type: Object as PropType<Recipe>, required: true},
    number: {type: Number, default: 0},
    title: {type: String, default: ''},
    text: {type: String, default: ''},
})

const diameter = ref(props.recipe?.diameter ?? 0)

/**
 * adjust the servings value according to the diameter difference
 * @param value the new diameter
 * @param setNumber sets the number the dialog is scaling
 */
function changeDiameter(value: number, setNumber: (number: number) => void) {
    if (props.recipe && props.recipe.diameter && props.recipe.diameter > 0) {
        setNumber((props.recipe.servings ? props.recipe.servings : 1) * Math.round(Math.pow(value / props.recipe.diameter, 2) * 100) / 100)
    }
}

/** the diameter as the recipe has it; the dialog starts from it every time it opens */
function resetDiameter() {
    diameter.value = props.recipe?.diameter ?? 0
}

/** back to the recipe's own servings and diameter */
function reset(setNumber: (number: number) => void) {
    resetDiameter()
    setNumber(props.recipe?.servings ?? 1)
}

</script>
