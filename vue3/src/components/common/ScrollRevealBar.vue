<template>
    <scroll-chrome-bar v-if="revealed" ref="bar" :edge="edge" :tone="tone">
        <slot></slot>
    </scroll-chrome-bar>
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

const props = defineProps({
    /** the element whose scrolling out of view above brings the bar */
    target: {type: Object as PropType<HTMLElement | null>, default: null},
    edge: {type: String as PropType<'top' | 'bottom'>, default: 'top'},
    tone: {type: String as PropType<'surface' | 'background'>, default: 'surface'},
})

const revealed = ref(false)
const bar = ref<InstanceType<typeof ScrollChromeBar> | null>(null)

/** the room the app's fixed top bar takes: an element behind it is out of view */
function topInset(): number {
    return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--v-layout-top')) || 0
}

watch(() => props.target, (element, _previous, onCleanup) => {
    revealed.value = false
    if (!element || typeof IntersectionObserver === 'undefined') {
        return
    }
    const observer = new IntersectionObserver(entries => {
        const entry = entries[entries.length - 1]
        // out of view above (not merely below the viewport, where it has not been scrolled past yet)
        revealed.value = !entry.isIntersecting && entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? topInset())
    }, {rootMargin: `-${topInset()}px 0px 0px 0px`})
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
