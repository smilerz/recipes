import {onBeforeUnmount, Ref, ref, watch} from 'vue'

/**
 * Which of the recipe's steps the reader is in: the one that crosses a band across the middle of the screen. Reading a step's instructions that
 * is the step whose ingredients are wanted. Between two steps, or above the first, nothing crosses the band and the last one stays.
 *
 * @param elements the steps' elements, in order (an entry can be null while it is not rendered)
 */
export function useCurrentStep(elements: Readonly<Ref<(HTMLElement | null)[]>>) {
    const current = ref(0)

    let observer: IntersectionObserver | null = null

    function stop() {
        observer?.disconnect()
        observer = null
    }

    watch(elements, list => {
        stop()
        if (typeof IntersectionObserver === 'undefined') {
            return
        }
        observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                const index = elements.value.indexOf(entry.target as HTMLElement)
                if (entry.isIntersecting && index >= 0) {
                    current.value = index
                }
            }
        }, {rootMargin: '-40% 0px -55% 0px'})
        list.forEach(element => element && observer!.observe(element))
    }, {immediate: true, flush: 'post', deep: true})

    onBeforeUnmount(stop)

    return {current}
}
