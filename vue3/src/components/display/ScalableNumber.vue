<template>
    <span class="step__scalable-num"
          :class="[props.factor===1 ? 'step__scalable-num_scaled_false' : (props.factor > 1 ? 'step__scalable-num_scaled_up':'step__scalable-num_scaled_down')]"
    ><food-amount :amount="number!" :factor="props.factor"></food-amount></span>
</template>

<script lang="ts" setup>

import FoodAmount from "@/components/display/FoodAmount.vue";

const props = defineProps({
    number: Number,
    factor: {
        type: Number,
        default: 4
    },
})
</script>
