<template>
    <!-- a number that gets scaled (servings): − / + in the field, ÷ at its left and × at its right. The defaults are the common case; each part can be turned off.
         Everything else (label, density, hide-details, class, ...) goes to the field itself. -->
    <v-number-input v-bind="$attrs" :model-value="modelValue" :control-variant="stepper ? 'split' : 'hidden'" :precision="precision" :min="min" :disabled="disabled"
                    @update:model-value="onInput">
        <template v-if="halveDouble" #prepend>
            <v-btn icon variant="text" :disabled="disabled" :aria-label="$t('Halve')" :title="$t('Halve')" data-test="scale-halve" @click="scale(0.5)">
                <v-icon icon="fa-solid fa-divide"></v-icon>
            </v-btn>
        </template>
        <template v-if="halveDouble" #append>
            <v-btn icon variant="text" :disabled="disabled" :aria-label="$t('Double')" :title="$t('Double')" data-test="scale-double" @click="scale(2)">
                <v-icon icon="fa-solid fa-times"></v-icon>
            </v-btn>
        </template>
    </v-number-input>
</template>

<script setup lang="ts">
import {useDialogEdits} from '@/composables/useDialogEdits'

import {PropType} from "vue";

defineOptions({inheritAttrs: false})

const props = defineProps({
    modelValue: {type: Number as PropType<number | null>, default: null},
    // ÷ at the left and × at the right of the field
    halveDouble: {type: Boolean, default: true},
    // − and + in the field
    stepper: {type: Boolean, default: true},
    precision: {type: Number, default: 2},
    min: {type: Number, default: 0},
    disabled: {type: Boolean, default: false},
})

const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()
const {markEdited} = useDialogEdits()

// both ways the user changes the number tell the dialog around it: the steps of the field fire no event the page can see
function onInput(value: number | null) {
    markEdited()
    emit('update:modelValue', value)
}

/** the number times the factor, to the precision of the field so no stray digits are left */
function scale(factor: number) {
    if (props.modelValue == null) return
    markEdited()
    emit('update:modelValue', Number((props.modelValue * factor).toFixed(props.precision)))
}
</script>
