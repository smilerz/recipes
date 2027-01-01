<template>
    <!-- no element of its own: the text sits directly in the cell or span around it, with the space before a fraction -->
    <template v-if="typeof written === 'object'">{{ written.whole > 0 ? written.whole : '' }}{{ ' ' }}<sup>{{ written.numerator }}</sup>&frasl;<sub>{{ written.denominator }}</sub></template>
    <template v-else>{{ written }}</template>
</template>

<script setup lang="ts">
/**
 * A food's amount scaled by a factor, as the user likes to read it: a decimal number, or a fraction.
 */
import {computed} from 'vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore.ts'
import {calculateFoodAmount} from '@/utils/number_utils.ts'

const props = defineProps<{amount: number, factor: number}>()

const written = computed(() => calculateFoodAmount(props.amount, props.factor, useUserPreferenceStore().userSettings.useFractions))
</script>
