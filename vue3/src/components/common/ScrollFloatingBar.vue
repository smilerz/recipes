<template>
    <!-- the slot takes no room: it sticks to the bottom of the page (above the app's bottom bar) and the bar hangs up from it, so it neither pushes
         the content nor leaves a gap at the end of the page -->
    <div class="scroll-floating-slot">
        <scroll-chrome-bar edge="bottom" bare>
            <slot></slot>
        </scroll-chrome-bar>
    </div>
</template>

<script setup lang="ts">
/**
 * A floating button at the bottom of a page that follows the scroll like the bars: out of the way as the page scrolls down, back as it scrolls
 * up, with nothing drawn around it. Put it at the end of the page's container; give it a row that aligns the button (the bar is full width).
 */
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'
</script>

<style scoped>
.scroll-floating-slot {
    position: sticky;
    bottom: var(--v-layout-bottom, 0px);
    height: 0;
    z-index: 3;
}

.scroll-floating-slot :deep(.chrome-bar) {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
}
</style>
