<template>
    <div class="horizontal-scroll-row" :class="{'horizontal-scroll-row--more-left': canScrollLeft, 'horizontal-scroll-row--more-right': canScrollRight}">
        <div ref="scroller" v-bind="$attrs" class="horizontal-scroll-row__scroller" :class="{'horizontal-scroll-row__scroller--nudge': nudging}" @animationend="nudging = false">
            <slot></slot>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * A row that scrolls sideways and makes that plain: the side with more to show fades out and the next item peeks; the row snaps to its
 * items. A row that fits has neither. The classes and attributes given to it (a role, a label) go on the scrolling element.
 */
import {ref} from 'vue'
import {useHorizontalScrollCue} from '@/composables/useHorizontalScrollCue'
import {useScrollHint} from '@/composables/useScrollHint'

defineOptions({inheritAttrs: false})

const scroller = ref<HTMLElement | null>(null)
const {canScrollLeft, canScrollRight} = useHorizontalScrollCue(scroller)
const {nudging} = useScrollHint(scroller, canScrollRight)
</script>

<style scoped>
.horizontal-scroll-row {
    position: relative;
}

.horizontal-scroll-row__scroller--nudge > :deep(*) {
    animation: row-nudge 0.9s ease-in-out;
}

@keyframes row-nudge {
    0%, 100% { translate: 0; }
    30% { translate: -28px 0; }
    55% { translate: 4px 0; }
    75% { translate: -10px 0; }
}

.horizontal-scroll-row__scroller {
    position: relative;
    display: flex;
    align-items: center;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    scroll-snap-type: x proximity;
}

.horizontal-scroll-row__scroller::-webkit-scrollbar {
    display: none;
}

.horizontal-scroll-row__scroller > :deep(*) {
    scroll-snap-align: start;
}

/* the clipped side fades out: the mask only hides, it paints no colour, so it follows any theme. The fades are shared (Tandoor.vue) */
.horizontal-scroll-row--more-right > .horizontal-scroll-row__scroller {
    mask-image: var(--side-fade-right);
}

.horizontal-scroll-row--more-left > .horizontal-scroll-row__scroller {
    mask-image: var(--side-fade-left);
}

.horizontal-scroll-row--more-left.horizontal-scroll-row--more-right > .horizontal-scroll-row__scroller {
    mask-image: var(--side-fade-both);
}
</style>
