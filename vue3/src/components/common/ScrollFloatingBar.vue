<template>
    <!-- the slot takes no room: it sticks to the bottom of the page (above the app's bottom bar) and what it holds hangs up from it, so it
         neither pushes the content nor leaves a gap at the end of the page -->
    <div class="scroll-floating-slot">
        <slot></slot>
    </div>
</template>

<script setup lang="ts">
/**
 * A small floating button at the bottom of a page, there for as long as the content it belongs to: it goes with that content as it scrolls
 * off. Put it at the end of the content's container; the button places itself (see ScrollPeekButton).
 */
</script>

<style scoped>
.scroll-floating-slot {
    position: sticky;
    bottom: var(--v-layout-bottom, 0px);
    height: 0;
    z-index: 3;
}

/* at the right: the navigation's own small button has the left */
.scroll-floating-slot :deep(.chrome-bar__compact) {
    left: auto;
    right: 12px;
}
</style>
