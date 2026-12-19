<template>
    <slot v-if="!props.active"></slot>
    <div v-else ref="root" class="chrome-bar" :style="rootStyle" :class="[`chrome-bar--${props.edge}`, {'chrome-bar--collapsed': collapsed, 'chrome-bar--static': isStatic, 'chrome-bar--divider': divider, 'chrome-bar--page': onPage, 'chrome-bar--on-background': props.tone === 'background', 'chrome-bar--at-edge': atEdge}]">
        <div ref="inner" class="chrome-bar__inner" :style="innerStyle">
            <slot></slot>
        </div>
        <scroll-peek-button v-if="collapsible" aria-expanded="false" :edge="props.edge" :shown="peekShown" @click="open"></scroll-peek-button>
    </div>
</template>

<script setup lang="ts">
/**
 * Pins a header or footer bar to its edge of whatever scrolls (a dialog's card, or the page: a model editor's Save and Delete bar). On mobile
 * the bars of a screen slide out of the way together as the content scrolls and come back when the scrolling changes direction (for that
 * swipe), each leaving one small button that brings them all back (see useScrollChrome); on desktop it stays where it is and only draws a
 * divider once content has scrolled under it. A bar with visible keyboard focus inside it is always shown, and a hidden bar is out of the tab order and the
 * accessibility tree (its small button is the way back in).
 *
 * The scroller is the one a container provides (DialogShell provides its card), else the nearest scrolling ancestor. Used by
 * VClosableCardTitle (header, opt-in) and DialogActions (footer), and through them by DialogShell, and directly by a page's action bar (the
 * ingredient editor's Save All); anything else should use one of those.
 */
import {computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue'
import {useDisplay} from 'vuetify'
import ScrollPeekButton from '@/components/common/ScrollPeekButton.vue'
import {bottomNavOffset, pageBottomButtons, pageTopBars, SCROLL_CHROME_PEEK_KEY, SCROLL_CHROME_SCROLLER_KEY, useScrollChrome} from '@/composables/useScrollChrome'
import {usePrefersReducedMotion} from '@/composables/usePrefersReducedMotion'

const FIELD = 'input:not([disabled]):not([type="hidden"]), textarea:not([disabled])'
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const props = defineProps({
    edge: {type: String as () => 'top' | 'bottom', required: true},
    /** renders the content as it is, without a bar around it */
    active: {type: Boolean, default: true},
    /** whether the bar holds something worth getting out of the way; one with only Back moves along with the others */
    counts: {type: Boolean, default: true},
    /** gives way to another bar at the top of the page, so it is not counted as one */
    yields: {type: Boolean, default: false},
    /** what the bar is painted as: a surface (over a card), or the page (a bar over a transparent list on the page) */
    tone: {type: String as () => 'surface' | 'background', default: 'surface'},
})

const {mobile} = useDisplay()
const reduceMotion = usePrefersReducedMotion()
// bars only move on mobile, and not for people who asked their system for less motion: for them the bars stay pinned, as on desktop
const collapsible = computed(() => mobile.value && !reduceMotion.value)

const root = ref<HTMLElement | null>(null)
const inner = ref<HTMLElement | null>(null)
const providedScroller = inject(SCROLL_CHROME_SCROLLER_KEY, undefined)
// the bar moves by exactly the distance scrolled, up to its own height: that is how far it has to go to be out of sight
const height = ref(0)
const measureHeight = () => { height.value = inner.value?.offsetHeight ?? 0 }
const heightObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measureHeight)
// the bar's element is not there while the bar is not active, and can arrive after mount (a page's head once its description is closed)
watch(inner, element => {
    heightObserver?.disconnect()
    if (element) heightObserver?.observe(element)
    measureHeight()
}, {flush: 'post'})
onBeforeUnmount(() => heightObserver?.disconnect())
const providedPeek = inject(SCROLL_CHROME_PEEK_KEY, undefined)
const {hidden, collapsed, enabled, divider, expand, hideNow, ignoreNextScroll, onPage, atEdge, bottomBarOnScreen} = useScrollChrome(root, props.edge, collapsible, providedScroller, () => height.value,
    {counts: () => props.counts, peek: () => providedPeek?.value})
// one small button brings every bar back: the one at the bottom, within reach of a thumb. A header has its own only where there is no bar below
const peekShown = computed(() => collapsed.value && (props.edge === 'bottom' || !bottomBarOnScreen.value))
// a bar that does not count stays where the content puts it unless the screen's bars are stepping aside
const isStatic = computed(() => !props.counts && !(collapsible.value && enabled.value))
// a page's bottom bar sits on the app's navigation, so it follows it down
const rootStyle = computed(() => (props.edge === 'bottom' && onPage.value && bottomNavOffset.value > 0 ? {'--chrome-bar-nav-offset': `${bottomNavOffset.value}px`} : undefined))
// a header leaves upwards, a footer downwards
const innerStyle = computed(() => (hidden.value > 0 ? {transform: `translateY(${props.edge === 'top' ? -hidden.value : hidden.value}px)`} : undefined))

// the app gives its navigation a peek button of its own only on a page where no bar at the bottom has one
const countsAsBottomButton = computed(() => collapsible.value && props.edge === 'bottom' && onPage.value)
watch(countsAsBottomButton, counts => pageBottomButtons.value += counts ? 1 : -1)
onBeforeUnmount(() => {
    if (countsAsBottomButton.value) pageBottomButtons.value--
})

// bars pinned to the same edge would lie on top of each other: a head that yields needs to know there is another
const isTopBar = computed(() => !props.yields && props.edge === 'top' && onPage.value)
watch(isTopBar, is => pageTopBars.value += is ? 1 : -1)
onBeforeUnmount(() => {
    if (isTopBar.value) pageTopBars.value--
})

/** ignoreNextScroll: for a page that scrolls itself (a list scrolling today into place), that scroll is not the user's. hideNow: for a bar added
 * while the user scrolls down, which must start out of sight. */
defineExpose({ignoreNextScroll, hideNow})

/** opens the bar and puts focus in it: the small button hides itself once the bar is open, so it must not keep focus */
function open() {
    expand()
    // a field (the search box of a header) is where the user was typing, so it gets the focus before a button does
    nextTick(() => (inner.value?.querySelector<HTMLElement>(FIELD) ?? inner.value?.querySelector<HTMLElement>(FOCUSABLE))?.focus({preventScroll: true}))
}
</script>

<style scoped>
/* a bar goes and comes over Vuetify's own layout motion */
.chrome-bar {
    --chrome-bar-motion: 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

/* the bar clips its own sliding content, so sliding never adds scrollable overflow (which made the content jump) */
.chrome-bar {
    position: sticky;
    z-index: 3;
    flex: 0 0 auto;
    overflow: hidden;
    /* the bar's own box never blocks the content under it, only what is drawn in it does */
    pointer-events: none;
}

.chrome-bar--top {
    top: 0;
}

.chrome-bar--bottom {
    bottom: 0;
    margin-top: auto;
}

/* on a page the app's own bars (the app bar, the bottom navigation) are fixed over the viewport: a pinned bar sits inside them */
.chrome-bar--page.chrome-bar--top {
    top: var(--v-layout-top, 0px);
}

.chrome-bar--page.chrome-bar--bottom {
    bottom: calc(var(--v-layout-bottom, 0px) - var(--chrome-bar-nav-offset, 0px));
    transition: bottom var(--chrome-bar-motion);
}

.chrome-bar.chrome-bar--static {
    position: static;
}

.chrome-bar__inner {
    pointer-events: auto;
    background: rgb(var(--v-theme-surface));
    transition: transform var(--chrome-bar-motion), box-shadow 0.2s ease;
}

.chrome-bar--top.chrome-bar--divider .chrome-bar__inner {
    box-shadow: 0 1px 0 rgba(var(--v-border-color), var(--v-border-opacity));
}

.chrome-bar--bottom.chrome-bar--divider .chrome-bar__inner {
    box-shadow: 0 -1px 0 rgba(var(--v-border-color), var(--v-border-opacity));
}

/* at its own edge a bar is where the content leaves room for it already, so it appears there at once: sliding in again as the edge is reached
   looked like the bar jumping about (leaving the edge still slides it away) */
.chrome-bar--at-edge,
.chrome-bar--at-edge .chrome-bar__inner {
    transition: none !important;
}

/* over the page, not a card */
.chrome-bar--on-background .chrome-bar__inner {
    background: rgb(var(--v-theme-background));
}

/* fully out of sight: hidden from the tab order and the accessibility tree too (its small button is the way back in) */
.chrome-bar--collapsed .chrome-bar__inner {
    pointer-events: none;
    visibility: hidden;
}

/* visible keyboard focus inside the bar (not a tap or click, which leave focus behind): it is shown in full */
.chrome-bar .chrome-bar__inner:has(:focus-visible) {
    transform: none !important;
    pointer-events: auto;
    visibility: visible;
}

/* a collapsed bar that stays shown because focus is inside it (a search box being typed in) has no use for the small button over it */
.chrome-bar--collapsed:has(.chrome-bar__inner :focus-visible) .chrome-bar__compact {
    opacity: 0;
    pointer-events: none;
    visibility: hidden;
}

@media (prefers-reduced-motion: reduce) {
    .chrome-bar--page.chrome-bar--bottom,
    .chrome-bar__inner {
        transition: none;
    }
}
</style>
