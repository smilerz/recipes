<template>
    <v-tabs v-model="tab" :disabled="props.loading" grow>
        <slot></slot>
    </v-tabs>
</template>

<script setup lang="ts">
/**
 * The tab strip of an editor, or of a page of tabs: the tabs share the width, and none can be picked while it loads. The tabs (v-tab) are
 * its content; the window under it stays with the page.
 */
const props = defineProps({
    loading: {type: Boolean, default: false},
})

const tab = defineModel<string>()
</script>
