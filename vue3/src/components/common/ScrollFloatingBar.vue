<template>
    <!-- the slot takes no room: it is fixed to the bottom of the screen (above the app's bottom bar) and what it holds hangs up from it, so it
         neither pushes the content nor leaves a gap at the end of the page -->
    <div class="scroll-floating-slot" :style="navStyle">
        <slot></slot>
    </div>
</template>

<script setup lang="ts">
/**
 * A small floating button at the bottom of the screen. It stays where it is as the page scrolls; what it belongs to says when it is shown (see
 * ScrollPeekButton). It is on the row of the navigation's own small button: while the navigation is there it is above it, and when the
 * navigation has moved off the screen it drops down to that row. Put it in the container of the content it belongs to; the button places itself.
 */
import {computed} from 'vue'
import {bottomNavOffset} from '@/composables/useScrollChrome'

const navStyle = computed(() => (bottomNavOffset.value > 0 ? {'--floating-nav-offset': `${bottomNavOffset.value}px`} : undefined))
</script>

<style scoped>
.scroll-floating-slot {
    position: fixed;
    left: 0;
    right: 0;
    /* never lower than the phone's home indicator: with the navigation gone the button would sit in that strip, against the rounded corner */
    bottom: max(calc(var(--v-layout-bottom, 0px) - var(--floating-nav-offset, 0px)), env(safe-area-inset-bottom, 0px));
    height: 0;
    z-index: 3;
    /* it must not catch a touch that is meant for the page: only the button does */
    pointer-events: none;
    /* the motion of the bars it moves with (ScrollChromeBar's --chrome-bar-motion), so it and the bottom navigation arrive together */
    transition: bottom 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.scroll-floating-slot :deep(.chrome-bar__compact.scroll-peek--shown) {
    pointer-events: auto;
}

/* at the right: the navigation's own small button has the left */
.scroll-floating-slot :deep(.chrome-bar__compact) {
    left: auto;
    right: 12px;
}

@media (prefers-reduced-motion: reduce) {
    .scroll-floating-slot {
        transition: none;
    }
}
</style>
