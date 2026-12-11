<template>
    <div class="horizontal-scroll-row" :class="{'horizontal-scroll-row--more-left': canScrollLeft, 'horizontal-scroll-row--more-right': canScrollRight}">
        <div ref="scroller" v-bind="$attrs" class="horizontal-scroll-row__scroller">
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

defineOptions({inheritAttrs: false})

const scroller = ref<HTMLElement | null>(null)
const {canScrollLeft, canScrollRight} = useHorizontalScrollCue(scroller)
</script>

<style scoped>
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
</style>
