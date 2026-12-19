import {onBeforeUnmount, Ref, ref, watch} from 'vue'
import {insetMargin} from '@/composables/useElementsInView'

/**
 * Whether an element has been scrolled off the top of the screen: it is above what the reader sees, not merely below it where it is still to
 * come. Where the browser cannot say, it has been, so what depends on it is there rather than never shown.
 *
 * @param target the element (null while there is none: it has not been scrolled past)
 * @param inset the px at the top and at the bottom of the window that a bar covers (see useElementsInView)
 */
export function useScrolledPast(target: Readonly<Ref<HTMLElement | null>>, inset?: () => {top: number, bottom: number}) {
    const past = ref(typeof IntersectionObserver === 'undefined')

    let observer: IntersectionObserver | null = null

    function stop() {
        observer?.disconnect()
        observer = null
    }

    watch([target, () => insetMargin(inset)], ([element, rootMargin]) => {
        stop()
        if (typeof IntersectionObserver === 'undefined') {
            return
        }
        past.value = false
        if (!element) {
            return
        }
        observer = new IntersectionObserver(entries => {
            const entry = entries[entries.length - 1]
            past.value = !entry.isIntersecting && entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0)
        }, {rootMargin})
        observer.observe(element)
    }, {immediate: true, flush: 'post'})

    onBeforeUnmount(stop)

    return past
}
