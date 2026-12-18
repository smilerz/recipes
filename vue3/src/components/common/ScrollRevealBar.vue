<template>
    <!-- the slot takes no room: a bar added in the page's flow would push the content down by its height while the user is scrolling -->
    <div v-if="revealed" class="scroll-reveal-slot">
        <scroll-chrome-bar ref="bar" edge="top" :tone="tone">
            <slot></slot>
        </scroll-chrome-bar>
    </div>
</template>

<script setup lang="ts">
/**
 * A bar that does not exist at rest: it is added once an element of the page (its head, whose actions are now out of reach) has scrolled out of
 * view above the app's top bar, and removed again when the element is back in view. It starts hidden, so it never pops in while the user is
 * scrolling down; from then on it is a ScrollChromeBar: out of the way as the page scrolls down, back as it scrolls up, with the small button
 * of a hidden bar to open it.
 */
import {nextTick, PropType, ref, watch} from 'vue'
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'
import {barsCoverage} from '@/composables/useElementsInView'

const props = defineProps({
    /** the element whose scrolling out of view above brings the bar */
    target: {type: Object as PropType<HTMLElement | null>, default: null},
    tone: {type: String as PropType<'surface' | 'background'>, default: 'surface'},
})

const revealed = ref(false)
const bar = ref<InstanceType<typeof ScrollChromeBar> | null>(null)

/** the room the app's fixed top bar takes: an element behind it is out of view (the layout sets it on its main area, around the element) */
function topInset(element: HTMLElement): number {
    return barsCoverage(element, 0).top
}

watch(() => props.target, (element, _previous, onCleanup) => {
    revealed.value = false
    if (!element || typeof IntersectionObserver === 'undefined') {
        return
    }
    const observer = new IntersectionObserver(entries => {
        const entry = entries[entries.length - 1]
        // out of view above (not merely below the viewport, where it has not been scrolled past yet)
        revealed.value = !entry.isIntersecting && entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? topInset(element))
    }, {rootMargin: `-${topInset(element)}px 0px 0px 0px`})
    observer.observe(element)
    onCleanup(() => observer.disconnect())
}, {immediate: true, flush: 'post'})

// added while the user is scrolling down: it must not appear in the way, so it starts out of sight
watch(revealed, async isRevealed => {
    if (isRevealed) {
        await nextTick()
        bar.value?.hideNow()
    }
})
</script>

<style scoped>
/* the same shadow as the bottom navigation (Vuetify's second elevation level): the bar is the page's top bar, not a line in its content */
.scroll-reveal-slot :deep(.chrome-bar--top.chrome-bar--divider .chrome-bar__inner) {
    box-shadow: 0 1px 2px rgba(var(--v-shadow-color), 0.3), 0 2px 6px 2px rgba(var(--v-shadow-color), 0.15);
}

/* zero height, stuck under the app bar: the bar inside hangs from it and moves with the scroll */
.scroll-reveal-slot {
    position: sticky;
    top: var(--v-layout-top, 0px);
    height: 0;
    z-index: 3;
}
</style>
