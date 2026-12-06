<template>
    <dialog-shell v-model="dialog" max-width="600px" :title="$t('Preview')" flush>
        <book-entry-card variant="flat" :recipe-overview="props.recipe as RecipeOverview"></book-entry-card>
    </dialog-shell>
</template>

<script setup lang="ts">
import {PropType, computed} from "vue";
import {Recipe, RecipeOverview} from "@/openapi";
import DialogShell from '@/components/dialogs/DialogShell.vue'
import BookEntryCard from "@/components/display/BookEntryCard.vue";

const props = defineProps({
    recipe: {type: Object as PropType<Recipe | RecipeOverview>, required: true},
    modelValue: {type: Boolean, default: false},
})

const emit = defineEmits(['update:modelValue'])

const dialog = computed({
    get: () => props.modelValue,
    set: (val: boolean) => emit('update:modelValue', val),
})
</script>
