<template>
    <div class="horizontal-scroll-row" :class="{'horizontal-scroll-row--more-left': canScrollLeft, 'horizontal-scroll-row--more-right': canScrollRight}">
        <div ref="scroller" v-bind="$attrs" class="horizontal-scroll-row__scroller">
            <slot></slot>
        </div>
        <v-btn v-if="canScrollLeft" data-test="scroll-left" class="horizontal-scroll-row__step horizontal-scroll-row__step--left" icon="fa-solid fa-chevron-left"
               size="x-small" variant="tonal" :aria-label="$t('Previous')" @click="scrollStep(-1)"></v-btn>
        <v-btn v-if="canScrollRight" data-test="scroll-right" class="horizontal-scroll-row__step horizontal-scroll-row__step--right" icon="fa-solid fa-chevron-right"
               size="x-small" variant="tonal" :aria-label="$t('Next')" @click="scrollStep(1)"></v-btn>
    </div>
</template>

<script setup lang="ts">
/**
 * A row that scrolls sideways and makes that plain: the side with more to show fades out and has a button that scrolls one step; the
 * next item peeks and the row snaps to its items. A row that fits has neither. The classes and attributes given to it (a role, a label)
 * go on the scrolling element.
 */
import {ref} from 'vue'
import {useHorizontalScrollCue} from '@/composables/useHorizontalScrollCue'

defineOptions({inheritAttrs: false})

const scroller = ref<HTMLElement | null>(null)
const {canScrollLeft, canScrollRight, scrollStep} = useHorizontalScrollCue(scroller)
</script>

<style scoped>
.horizontal-scroll-row {
    position: relative;
}

.horizontal-scroll-row__scroller {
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

/* the clipped side fades out: the mask only hides, it paints no colour, so it follows any theme */
.horizontal-scroll-row--more-right > .horizontal-scroll-row__scroller {
    mask-image: linear-gradient(to right, black calc(100% - 56px), transparent);
}

.horizontal-scroll-row--more-left > .horizontal-scroll-row__scroller {
    mask-image: linear-gradient(to left, black calc(100% - 56px), transparent);
}

.horizontal-scroll-row--more-left.horizontal-scroll-row--more-right > .horizontal-scroll-row__scroller {
    mask-image: linear-gradient(to right, transparent, black 56px, black calc(100% - 56px), transparent);
}

.horizontal-scroll-row__step {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    z-index: 1;
}

.horizontal-scroll-row__step--left {
    left: 0;
}

.horizontal-scroll-row__step--right {
    right: 0;
}
</style>
