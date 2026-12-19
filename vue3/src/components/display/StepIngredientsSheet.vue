<template>
    <dialog-shell v-model="open" sheet :title="title">
        <!-- previous and next in the header; the shell's close button is after them -->
        <template #title>
            <div class="d-flex align-center ga-1 flex-grow-1 min-width-0">
                <v-btn data-test="sheet-prev" icon="fa-solid fa-chevron-left" variant="text" size="small" :disabled="previousIndex === undefined"
                       :aria-label="$t('Previous')" :title="$t('Previous')" @click="previousIndex !== undefined && emit('update:stepIndex', previousIndex)"></v-btn>
                <div data-test="sheet-title" class="flex-grow-1 text-center text-title-medium text-truncate">{{ title }}</div>
                <v-btn data-test="sheet-next" icon="fa-solid fa-chevron-right" variant="text" size="small" :disabled="nextIndex === undefined"
                       :aria-label="$t('Next')" :title="$t('Next')" @click="nextIndex !== undefined && emit('update:stepIndex', nextIndex)"></v-btn>
            </div>
        </template>
        <ingredients-table v-if="step" v-model="step.ingredients" :ingredient-factor="ingredientFactor"
                           :show-actions="deviceSettings.recipe_stepShowActions"
                           :show-checkbox="deviceSettings.recipe_stepShowCheckboxes"
                           @scale="(factor: number) => emit('scale', factor)"></ingredients-table>
    </dialog-shell>
</template>

<script setup lang="ts">
/**
 * The ingredients of one step in a bottom sheet, for the phone's recipe view: the step the reader is in, with previous and next for the others.
 * The step lists its ingredients above its instructions, so reading the instructions they have scrolled out of view; this brings them back
 * without losing the place. It shows the same ingredient table as the step does, on the same ingredient objects (a ticked ingredient is ticked
 * in both), at the page's scale. Steps without ingredients of their own are skipped.
 */
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'
import type {Step} from '@/openapi'
import IngredientsTable from '@/components/display/IngredientsTable.vue'
import DialogShell from '@/components/dialogs/DialogShell.vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

const props = defineProps<{
    steps: Step[]
    /** the step the reader is in */
    stepIndex: number
    ingredientFactor: number
}>()

const open = defineModel<boolean>({default: false})

const emit = defineEmits<{
    'update:stepIndex': [index: number]
    scale: [factor: number]
}>()

const {t} = useI18n()
const deviceSettings = useUserPreferenceStore().deviceSettings

/** the steps that have ingredients of their own, by index */
const withIngredients = computed(() => props.steps.flatMap((step, index) => (step.ingredients?.length ? [index] : [])))

/** the step shown: the one the reader is in, or the nearest one before it that has ingredients (else the first that has) */
const shownIndex = computed(() => {
    const list = withIngredients.value
    return [...list].reverse().find(index => index <= props.stepIndex) ?? list[0]
})

const step = computed(() => (shownIndex.value === undefined ? undefined : props.steps[shownIndex.value]))
const position = computed(() => withIngredients.value.indexOf(shownIndex.value as number))
const previousIndex = computed(() => withIngredients.value[position.value - 1])
const nextIndex = computed(() => withIngredients.value[position.value + 1])
const title = computed(() => step.value?.name || `${t('Step')} ${(shownIndex.value ?? 0) + 1}`)
</script>
