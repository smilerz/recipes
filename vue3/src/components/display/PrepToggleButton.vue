<template>
    <!-- Prep turns a related recipe on; once on it says what pressing it does next: a food goes back to its shopping line (Shop), a recipe
         a step embeds has no line to go back to, so it is left out (Skip). The same button is used on the meal plan and in the shopping dialog. -->
    <!-- the project's small inline action: an action-intent colour, tonal, with a leading icon. Off it creates (create); on it undoes (cancel) -->
    <v-btn size="small" variant="tonal" :color="modelValue ? 'warning' : 'success'" :prepend-icon="icon" class="text-none flex-shrink-0"
           :aria-pressed="String(modelValue)" :aria-label="label" :disabled="disabled" data-test="prep-button" @click="press">
        {{ text }}
    </v-btn>
</template>

<script setup lang="ts">
import {computed, PropType} from "vue";
import {useI18n} from "vue-i18n";

const props = defineProps({
    modelValue: {type: Boolean, default: false},
    // a food made from a recipe has a shopping line to go back to; a recipe a step embeds does not
    kind: {type: String as PropType<'food' | 'embedded'>, default: 'food'},
    name: {type: String, default: ''},
    disabled: {type: Boolean, default: false},
})

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const {t} = useI18n()

// the cooking glyph the icon language reserves for cooking; once on, the way back: the cart for a food, a cross for a recipe with no line to return to
const icon = computed(() => !props.modelValue ? 'fa-solid fa-utensils' : props.kind === 'food' ? '$shopping' : '$close')
const text = computed(() => !props.modelValue ? t('Prep') : props.kind === 'food' ? t('Shop') : t('Skip'))
const label = computed(() => !props.modelValue ? t('PrepItName', {name: props.name}) : props.kind === 'food' ? t('ShopForName', {name: props.name}) : t('SkipName', {name: props.name}))

function press() {
    if (!props.disabled) emit('update:modelValue', !props.modelValue)
}
</script>
