<template>
    <template v-if="food">
        <!-- in the pantry: the jar, tinted by the earliest expiry -->
        <pantry-jar-indicator v-if="stocked" data-test="cue-pantry" :in-inventory="true" :earliest-expiry="food.earliestExpiry" size="x-small" class="ml-1"></pantry-jar-indicator>
        <!-- a substitute covers it: not the same as having the food, so its own mark -->
        <v-icon v-else-if="food.substituteOnhand" data-test="cue-substitute" icon="fa-solid fa-right-left" color="warning" size="x-small" class="ml-1"
                :aria-label="substituteAvailableLabel(food, $t)"></v-icon>
        <span v-if="!stocked && food.substituteOnhand" class="text-body-small text-medium-emphasis ml-1">({{ food.availableSubstitutes?.[0]?.name }})</span>
        <!-- already on a shopping list: ticking it would add it twice -->
        <v-icon v-if="listed" data-test="cue-listed" icon="$shopping" color="success" size="x-small" class="ml-1" role="img" :aria-label="$t('OnShoppingList')"></v-icon>
    </template>
</template>

<script setup lang="ts">

import {computed, PropType} from "vue";
import {Food} from "@/openapi";
import {parseBooleanAnnotation} from "@/utils/model_utils.ts";
import {substituteAvailableLabel} from "@/utils/pantry_utils.ts";
import PantryJarIndicator from "@/components/display/PantryJarIndicator.vue";

const props = defineProps({
    food: {type: Object as PropType<Food | null | undefined>, required: false, default: undefined},
})

const stocked = computed(() => parseBooleanAnnotation(props.food?.inInventory))
const listed = computed(() => parseBooleanAnnotation(props.food?.shopping))
</script>
