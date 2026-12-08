<template>
    <slot v-if="!props.active"></slot>
    <div v-else ref="root" class="chrome-bar" :class="[`chrome-bar--${props.edge}`, {'chrome-bar--collapsed': collapsed, 'chrome-bar--divider': divider, 'chrome-bar--page': onPage, 'chrome-bar--on-background': props.tone === 'background', 'chrome-bar--at-edge': atEdge}]">
        <div ref="inner" class="chrome-bar__inner">
            <slot></slot>
        </div>
        <v-btn v-if="collapsible" class="chrome-bar__compact" :class="`chrome-bar__compact--${props.edge}`" icon="$more" width="56" height="32" rounded="pill" elevation="3" :aria-label="$t('More')"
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
import {computed, inject, nextTick, ref} from 'vue'
import {useDisplay} from 'vuetify'
import {SCROLL_CHROME_SCROLLER_KEY, useScrollChrome} from '@/composables/useScrollChrome'
import {usePrefersReducedMotion} from '@/composables/usePrefersReducedMotion'

const FIELD = 'input:not([disabled]):not([type="hidden"]), textarea:not([disabled])'
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const props = defineProps({
    edge: {type: String as () => 'top' | 'bottom', required: true},
    /** renders the content as it is, without a bar around it */
    active: {type: Boolean, default: true},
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
const {collapsed, divider, expand, onPage, atEdge} = useScrollChrome(root, props.edge, collapsible, providedScroller)

/** opens the bar and puts focus in it: the small button hides itself once the bar is open, so it must not keep focus */
function open() {
    expand()
    // a field (the search box of a header) is where the user was typing, so it gets the focus before a button does
    nextTick(() => (inner.value?.querySelector<HTMLElement>(FIELD) ?? inner.value?.querySelector<HTMLElement>(FOCUSABLE))?.focus({preventScroll: true}))
}
</script>

<style scoped>
/* every bar that moves with the page (these, the bottom navigation, the layout under them) uses Vuetify's own layout motion, so they
   arrive together; a different duration or easing reads as bars moving independently */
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
    transition: top var(--chrome-bar-motion);
}

/* the navigation under it hides and shows: the layout offset changes at once, the bar glides to it with the navigation's motion instead of jumping */
.chrome-bar--page.chrome-bar--bottom {
    bottom: var(--v-layout-bottom, 0px);
    transition: bottom var(--chrome-bar-motion);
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

/* collapsed: slid out, then hidden from the tab order and the accessibility tree once the slide is done */
.chrome-bar--top.chrome-bar--collapsed .chrome-bar__inner {
    transform: translateY(-100%);
    pointer-events: none;
    visibility: hidden;
    transition: transform var(--chrome-bar-motion), box-shadow 0.2s ease, visibility 0s 0.2s;
}

.chrome-bar--bottom.chrome-bar--collapsed .chrome-bar__inner {
    transform: translateY(100%);
    pointer-events: none;
    visibility: hidden;
    transition: transform var(--chrome-bar-motion), box-shadow 0.2s ease, visibility 0s 0.2s;
}

/* visible keyboard focus inside the bar (not a tap or click, which leave focus behind): it is shown in full */
.chrome-bar .chrome-bar__inner:has(:focus-visible) {
    transform: none;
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
