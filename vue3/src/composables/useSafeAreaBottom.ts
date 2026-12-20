import {onBeforeUnmount, onMounted, ref} from 'vue'

/**
 * The height in pixels of the strip at the bottom of the screen that the device keeps for itself (an iPhone's home indicator), 0 on a screen with
 * none. The browser gives it only as the CSS value env(safe-area-inset-bottom); Vuetify's layout wants numbers, so a hidden element that takes
 * that value as its padding is measured. It is read again when the screen turns.
 */
export function useSafeAreaBottom() {
    const height = ref(0)
    let probe: HTMLElement | null = null

    function measure() {
        height.value = probe ? Math.round(parseFloat(getComputedStyle(probe).paddingBottom) || 0) : 0
    }

    onMounted(() => {
        probe = document.createElement('div')
        probe.setAttribute('aria-hidden', 'true')
        probe.style.cssText = 'position:fixed;left:0;bottom:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-bottom:env(safe-area-inset-bottom, 0px)'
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

    return height
}
