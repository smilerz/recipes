import {onBeforeUnmount, Ref, ref, watch} from 'vue'

/**
 * Whether any of some elements is on the screen at all (useCurrentStep says which one the reader is in; this says whether the reader is among
 * them). Where the browser cannot say, they count as in view, so what depends on it is there rather than never shown.
 *
 * @param elements the elements (an entry can be null while it is not rendered)
 * @param inset the px at the top and at the bottom of the window that a bar covers: an element under the app bar is not one the reader sees.
 * It is read again when what it reads changes
 */
/** the rootMargin for an observer of what the reader sees: the window less what a bar covers at the top and at the bottom */
export function insetMargin(inset?: () => {top: number, bottom: number}) {
    const {top, bottom} = inset?.() ?? {top: 0, bottom: 0}
    return `${-top}px 0px ${-bottom}px 0px`
}

export function useElementsInView(elements: Readonly<Ref<(HTMLElement | null)[]>>, inset?: () => {top: number, bottom: number}) {
    const inView = ref(typeof IntersectionObserver === 'undefined')

    let observer: IntersectionObserver | null = null

    function stop() {
        observer?.disconnect()
        observer = null
    }

    watch([elements, () => insetMargin(inset)], ([list, rootMargin]) => {
        stop()
        if (typeof IntersectionObserver === 'undefined') {
            return
        }
        const visible = new Set<Element>()
        inView.value = false
        observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (entry.isIntersecting) {
                    visible.add(entry.target)
                } else {
                    visible.delete(entry.target)
                }
            }
            inView.value = visible.size > 0
        }, {rootMargin})
        list.forEach(element => element && observer!.observe(element))
    }, {immediate: true, flush: 'post', deep: true})

    onBeforeUnmount(stop)

    return inView
}

/**
 * What the app bar (top) and the bottom navigation (bottom) cover of the window, in px, for useElementsInView. The layout sets its sizes on its
 * main area, so they are read from an element in it. The navigation keeps its place in the layout when it moves off the screen (`navOffset` is
 * how far it has moved), so what it covers is less by as much.
 */
export function barsCoverage(host: Element, navOffset: number) {
    const css = getComputedStyle(host)
    const px = (name: string) => parseFloat(css.getPropertyValue(name)) || 0
    return {top: px('--v-layout-top'), bottom: Math.max(0, px('--v-layout-bottom') - navOffset)}
}

/**
 * `covered` with the upper half of what the reader sees added to what is covered at the top, so that only the lower half counts as the screen.
 * Once only the upper half of the screen is the end of something, the reader is in what follows it.
 *
 * @param covered what the bars cover (see barsCoverage)
 * @param windowHeight the height of the window in px
 */
export function lowerHalf(covered: {top: number, bottom: number}, windowHeight: number) {
    const seen = Math.max(0, windowHeight - covered.top - covered.bottom)
    return {top: covered.top + seen / 2, bottom: covered.bottom}
}
