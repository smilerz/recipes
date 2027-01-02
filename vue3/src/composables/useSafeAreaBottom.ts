import {onBeforeUnmount, onMounted, ref} from 'vue'

/**
 * The size in pixels of the strip at one edge of the screen that the device keeps for itself (an iPhone's status bar, notch or home indicator),
 * 0 on a screen with none. The browser gives it only as the CSS value env(safe-area-inset-*); Vuetify's layout wants numbers, so a hidden element
 * that takes that value as its padding is measured. It is read again when the screen turns.
 */
export function useSafeAreaInset(side: 'top' | 'bottom' | 'left' | 'right') {
    const size = ref(0)
    let probe: HTMLElement | null = null
    const padding = ({top: 'paddingTop', bottom: 'paddingBottom', left: 'paddingLeft', right: 'paddingRight'} as const)[side]

    function measure() {
        size.value = probe ? Math.round(parseFloat(getComputedStyle(probe)[padding]) || 0) : 0
    }

    onMounted(() => {
        probe = document.createElement('div')
        probe.setAttribute('aria-hidden', 'true')
        probe.setAttribute('data-safe-area', side)
        probe.style.cssText = `position:fixed;left:0;bottom:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-${side}:env(safe-area-inset-${side}, 0px)`
        document.body.appendChild(probe)
        measure()
        window.addEventListener('resize', measure)
        window.addEventListener('orientationchange', measure)
    })

    onBeforeUnmount(() => {
        window.removeEventListener('resize', measure)
        window.removeEventListener('orientationchange', measure)
        probe?.remove()
        probe = null
    })

    return size
}

/** the bottom strip (an iPhone's home indicator) */
export function useSafeAreaBottom() {
    return useSafeAreaInset('bottom')
}
