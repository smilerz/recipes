import {onBeforeUnmount, Ref, ref, watch} from 'vue'
import {peekGap} from '@/utils/row_peek'

/** distance in px from an end of the row that still counts as being at that end */
const END_TOLERANCE = 4

/**
 * Whether a horizontally scrolling row has more to show on its left or its right, so it can make plain that it scrolls (a fade on the clipped
 * side). It also spaces the items so that the clipped side cuts through one of them (see peekGap).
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

    function layOut() {
        const element = row.value
        if (element) {
            // measure with the row's own spacing, then widen it
            element.style.removeProperty('column-gap')
            const own = parseFloat(getComputedStyle(element).columnGap) || 0
            const items = Array.from(element.children as HTMLCollectionOf<HTMLElement>)
                .filter(child => child.offsetWidth > 0)
                .map(child => ({left: child.offsetLeft, width: child.offsetWidth}))
            const extra = peekGap(items, element.clientWidth)
            // important, to win over a gap utility class on the row
            if (extra > 0) element.style.setProperty('column-gap', `${own + extra}px`, 'important')
        }
        measure()
    }

    // the content can change size after the row is shown (labels arriving, a button appearing)
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(layOut)
    const childObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(records => {
        records.forEach(record => record.addedNodes.forEach(node => node instanceof Element && resizeObserver?.observe(node)))
        layOut()
    })
    let stopListening: (() => void) | null = null

    function stop() {
        stopListening?.()
        stopListening = null
        resizeObserver?.disconnect()
        childObserver?.disconnect()
    }

    watch(row, element => {
        stop()
        if (element) {
            element.addEventListener('scroll', measure, {passive: true})
            stopListening = () => element.removeEventListener('scroll', measure)
            resizeObserver?.observe(element)
            Array.from(element.children).forEach(child => resizeObserver?.observe(child))
            childObserver?.observe(element, {childList: true})
        }
        layOut()
    }, {immediate: true, flush: 'post'})

    onBeforeUnmount(stop)

    return {canScrollLeft, canScrollRight}
}
