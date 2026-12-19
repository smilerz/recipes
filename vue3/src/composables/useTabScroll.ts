import {nextTick, watch, type Ref} from 'vue'

/**
 * Each tab of a page has its own scroll depth. Leaving a tab remembers how far down it was; coming back finds it there, and a tab
 * that was not visited yet starts at the top (the page is one scroller for all its tabs, so without this the depth of the tab
 * left would carry over to the next one).
 */
export function useTabScroll(tab: Ref<string | undefined>, scroller: () => Element | null | undefined = () => document.scrollingElement) {
    const depths = new Map<string, number>()
    // before the DOM changes, while the tab that is left is still the one on the screen
    watch(tab, (next, previous) => {
        const element = scroller()
        if (!element) return
        if (previous !== undefined) depths.set(previous, element.scrollTop)
        nextTick(() => {
            element.scrollTop = next !== undefined ? depths.get(next) ?? 0 : 0
        })
    })
}
