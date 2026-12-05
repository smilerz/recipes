import {onBeforeUnmount, ref} from 'vue'

/**
 * Whether the user asked their system to reduce motion (iOS Reduce Motion, Android Remove animations, Windows animation effects off, ...),
 * kept up to date while the page is open. Unlike a shared singleton it is owned by the component that uses it, which stops listening when
 * it unmounts.
 */
export function usePrefersReducedMotion() {
    const reduced = ref(false)
    if (typeof window === 'undefined' || !window.matchMedia) {
        return reduced
    }

    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    reduced.value = query.matches
    const onChange = (event: { matches: boolean }) => {
        reduced.value = event.matches
    }
    query.addEventListener('change', onChange)
    onBeforeUnmount(() => query.removeEventListener('change', onChange))

    return reduced
}
