import {onBeforeUnmount, onMounted, ref} from 'vue'

/**
 * The size in pixels of the strip at one edge of the screen that the device keeps for itself (an iPhone's status bar, notch or home indicator),
 * 0 on a screen with none. The browser gives it only as the CSS value env(safe-area-inset-*); Vuetify's layout wants numbers, so a hidden element
 * that takes that value as its padding is measured. It is read again when the element changes size, which is when the value does, and when the
 * window is resized or turned.
 */
export function useSafeAreaInset(side: 'top' | 'bottom' | 'left' | 'right') {
    const size = ref(0)
    let probe: HTMLElement | null = null
    const padding = ({top: 'paddingTop', bottom: 'paddingBottom', left: 'paddingLeft', right: 'paddingRight'} as const)[side]

    let observer: ResizeObserver | null = null

    function measure() {
        if (!probe) {
            size.value = 0
            return
        }
        // the element is nothing but the padding, so its own size says the same where the style gives no number back
        const box = side === 'top' || side === 'bottom' ? probe.offsetHeight : probe.offsetWidth
        size.value = Math.round(parseFloat(getComputedStyle(probe)[padding]) || box || 0)
    }

    onMounted(() => {
        probe = document.createElement('div')
        probe.setAttribute('aria-hidden', 'true')
        probe.setAttribute('data-safe-area', side)
        probe.style.cssText = `position:fixed;left:0;bottom:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-${side}:env(safe-area-inset-${side}, 0px)`
        document.body.appendChild(probe)
        measure()
        // an iPhone home-screen app can start with 0 and give the strip its height later, without a resize
        if (typeof ResizeObserver !== 'undefined') {
            observer = new ResizeObserver(measure)
            observer.observe(probe, {box: 'border-box'})
        }
        window.addEventListener('resize', measure)
        window.addEventListener('orientationchange', measure)
    })

    onBeforeUnmount(() => {
        window.removeEventListener('resize', measure)
        window.removeEventListener('orientationchange', measure)
        observer?.disconnect()
        observer = null
        probe?.remove()
        probe = null
    })

    return size
}

/** the bottom strip (an iPhone's home indicator) */
export function useSafeAreaBottom() {
    return useSafeAreaInset('bottom')
}
