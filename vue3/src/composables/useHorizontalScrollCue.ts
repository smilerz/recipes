import {onBeforeUnmount, Ref, ref, watch} from 'vue'

/** distance in px from an end of the row that still counts as being at that end */
const END_TOLERANCE = 4
/** how much of the row's width a step scrolls; the rest stays in view so the user keeps their place */
const STEP = 0.8

/**
 * Whether a horizontally scrolling row has more to show on its left or its right, so it can make plain that it scrolls (a fade and a button on
 * the clipped side), and a way to scroll it by one step.
 */
export function useHorizontalScrollCue(row: Readonly<Ref<HTMLElement | null>>) {
    const canScrollLeft = ref(false)
    const canScrollRight = ref(false)

    function measure() {
        const element = row.value
        if (!element) {
            canScrollLeft.value = false
            canScrollRight.value = false
            return
        }
        canScrollLeft.value = element.scrollLeft > END_TOLERANCE
        canScrollRight.value = element.scrollWidth > element.clientWidth + element.scrollLeft + END_TOLERANCE
    }

    function scrollStep(direction: 1 | -1) {
        const element = row.value
        element?.scrollTo?.({left: element.scrollLeft + direction * element.clientWidth * STEP, behavior: 'smooth'})
    }

    // the content can change size after the row is shown (labels arriving, a button appearing)
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    let stopListening: (() => void) | null = null

    function stop() {
        stopListening?.()
        stopListening = null
        resizeObserver?.disconnect()
    }

    watch(row, element => {
        stop()
        if (element) {
            element.addEventListener('scroll', measure, {passive: true})
            stopListening = () => element.removeEventListener('scroll', measure)
            resizeObserver?.observe(element)
            Array.from(element.children).forEach(child => resizeObserver?.observe(child))
        }
        measure()
    }, {immediate: true, flush: 'post'})

    onBeforeUnmount(stop)

    return {canScrollLeft, canScrollRight, scrollStep}
}
