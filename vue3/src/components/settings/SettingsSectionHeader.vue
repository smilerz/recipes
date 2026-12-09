<template>
    <div class="mb-3">
        <div class="d-flex align-center ga-2">
            <h2 data-test="section-title" class="text-title-large flex-grow-1 my-0">{{ title }}</h2>
            <slot name="actions"></slot>
        </div>
        <v-divider class="mt-1"></v-divider>
    </div>
</template>

<script setup lang="ts">
/**
 * The heading of one settings page (they sit under the Settings page's own header): the section's title in one size, a divider, and a slot for what
 * belongs beside the title (a help button). Every settings page uses it, so none can differ in size or spacing.
 */
defineProps<{
    title: string
}>()
</script>
