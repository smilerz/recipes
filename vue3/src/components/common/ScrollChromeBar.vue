<template>
    <slot v-if="!props.active"></slot>
    <div v-else ref="root" class="chrome-bar" :style="rootStyle" :class="[`chrome-bar--${props.edge}`, {'chrome-bar--collapsed': collapsed, 'chrome-bar--settling': settling, 'chrome-bar--divider': divider, 'chrome-bar--page': onPage, 'chrome-bar--on-background': props.tone === 'background', 'chrome-bar--at-edge': atEdge, 'chrome-bar--bare': props.bare}]">
        <div ref="inner" class="chrome-bar__inner" :style="innerStyle">
            <slot></slot>
        </div>
        <v-btn v-if="collapsible && !props.bare" class="chrome-bar__compact" :class="`chrome-bar__compact--${props.edge}`" icon="$more" width="56" height="32" rounded="pill" elevation="3" :aria-label="$t('More')"
               aria-expanded="false" :tabindex="collapsed ? 0 : -1" @click="open"></v-btn>
    </div>
</template>

<script setup lang="ts">
/**
 * Pins a header or footer bar to its edge of whatever scrolls (a dialog's card, or the page: a model editor's Save and Delete bar). On mobile the bar slides out of the way while the content
 * scrolls down and comes back when the scrolling reverses (for that whole gesture), leaving one small button that slides it back at
 * any time; on desktop it stays where it is and only draws a divider once content has scrolled under it. A bar with visible keyboard focus inside it is always shown, and a hidden bar is out of the tab order and the
 * accessibility tree (its small button is the way back in).
 *
 * The scroller is the one a container provides (DialogShell provides its card), else the nearest scrolling ancestor. Used by
 * VClosableCardTitle (header, opt-in) and DialogActions (footer), and through them by DialogShell, and directly by a page's action bar (the
 * ingredient editor's Save All); anything else should use one of those.
 */
import {computed, inject, nextTick, onBeforeUnmount, onMounted, ref} from 'vue'
import {useDisplay} from 'vuetify'
import {bottomNavOffset, expandPageBottomBars, SCROLL_CHROME_SCROLLER_KEY, useScrollChrome} from '@/composables/useScrollChrome'
import {usePrefersReducedMotion} from '@/composables/usePrefersReducedMotion'

const FIELD = 'input:not([disabled]):not([type="hidden"]), textarea:not([disabled])'
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const props = defineProps({
    edge: {type: String as () => 'top' | 'bottom', required: true},
    /** renders the content as it is, without a bar around it */
    active: {type: Boolean, default: true},
    /** what the bar is painted as: a surface (over a card), or the page (a bar over a transparent list on the page) */
    tone: {type: String as () => 'surface' | 'background', default: 'surface'},
    /** nothing is drawn around the content (a floating button): no surface, no divider, no small button; only the content takes taps */
    bare: {type: Boolean, default: false},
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
onMounted(() => {
    measureHeight()
    if (inner.value) heightObserver?.observe(inner.value)
})
onBeforeUnmount(() => heightObserver?.disconnect())
const {hidden, collapsed, settling, divider, expand, hideNow, ignoreNextScroll, onPage, atEdge} = useScrollChrome(root, props.edge, collapsible, providedScroller, () => height.value)
// a page's bottom bar sits on the app's navigation, so it follows it down
const rootStyle = computed(() => (props.edge === 'bottom' && onPage.value && bottomNavOffset.value > 0 ? {'--chrome-bar-nav-offset': `${bottomNavOffset.value}px`} : undefined))
// a header leaves upwards, a footer downwards
const innerStyle = computed(() => (hidden.value > 0 ? {transform: `translateY(${props.edge === 'top' ? -hidden.value : hidden.value}px)`} : undefined))

/** ignoreNextScroll: for a page that scrolls itself (a list scrolling today into place), that scroll is not the user's. hideNow: for a bar added
 * while the user scrolls down, which must start out of sight. */
defineExpose({ignoreNextScroll, hideNow})

/** opens the bar and puts focus in it: the small button hides itself once the bar is open, so it must not keep focus */
function open() {
    if (props.edge === 'bottom' && onPage.value) {
        expandPageBottomBars()
    } else {
        expand()
    }
    // a field (the search box of a header) is where the user was typing, so it gets the focus before a button does
    nextTick(() => (inner.value?.querySelector<HTMLElement>(FIELD) ?? inner.value?.querySelector<HTMLElement>(FOCUSABLE))?.focus({preventScroll: true}))
}
</script>

<style scoped>
/* a bar follows the scroll one to one, so it has no transition while it does; only when the scrolling stops and a half-hidden bar settles to
   the nearer state, and when it is opened, it moves over Vuetify's own layout motion */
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
}

.chrome-bar__inner {
    pointer-events: auto;
    background: rgb(var(--v-theme-surface));
    transition: box-shadow 0.2s ease;
}

.chrome-bar--settling .chrome-bar__inner {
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

/* a floating button: the bar draws nothing, and the empty space around the button lets taps through to the page */
.chrome-bar--bare .chrome-bar__inner {
    background: transparent;
    box-shadow: none !important;
    pointer-events: none;
}

.chrome-bar--bare .chrome-bar__inner > * {
    pointer-events: auto;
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

.chrome-bar__compact {
    position: absolute;
    opacity: 0;
    transform: scale(0.7);
    pointer-events: none;
    visibility: hidden;
    /* light, so it stays out of the way of the content it floats over */
    color: rgba(var(--v-theme-on-surface), var(--v-disabled-opacity));
    background: rgba(var(--v-theme-surface), 0.3);
    transition: opacity 0.2s ease, transform 0.2s ease, visibility 0s 0.2s;
}

.chrome-bar__compact--top {
    top: 6px;
    right: 6px;
}

.chrome-bar__compact--bottom {
    bottom: 6px;
    left: 6px;
}

.chrome-bar--collapsed .chrome-bar__compact {
    opacity: 1;
    transform: none;
    pointer-events: auto;
    visibility: visible;
    transition: opacity 0.2s ease, transform 0.2s ease, visibility 0s;
}

/* a collapsed bar that stays shown because focus is inside it (a search box being typed in) has no use for the small button over it */
.chrome-bar--collapsed:has(.chrome-bar__inner :focus-visible) .chrome-bar__compact {
    opacity: 0;
    pointer-events: none;
    visibility: hidden;
}

/* the hit area reaches past the 56x32 button: 8px above and below, 4px to each side, a 64x48 touch target */
.chrome-bar__compact::after {
    content: '';
    position: absolute;
    inset: -8px -4px;
}

@media (prefers-reduced-motion: reduce) {
    .chrome-bar__inner,
    .chrome-bar__compact {
        transition: none;
    }
}
</style>
