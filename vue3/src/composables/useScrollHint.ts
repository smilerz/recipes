import {onBeforeUnmount, Ref, ref, watch} from 'vue'
import {usePrefersReducedMotion} from '@/composables/usePrefersReducedMotion'

/** ms after a row appears before it is nudged, so the eye is on it by then */
export const NUDGE_DELAY = 1200
const NUDGE_EVERY = 24 * 60 * 60 * 1000
/** px of scrolling that shows the row is known to scroll */
const USED_DISTANCE = 8
const STORAGE_KEY = 'TANDOOR_ROW_HINT'

type Hint = {used?: boolean, nudgedAt?: number}

const read = (): Hint => JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')
const remember = (change: Hint) => window.localStorage.setItem(STORAGE_KEY, JSON.stringify({...read(), ...change}))

/**
 * Says when a sideways row should give a little bounce: when it has more to show, at most once a day, and never again once any such row
 * has been scrolled on this device. Not for people who asked their system for less motion.
 */
export function useScrollHint(row: Readonly<Ref<HTMLElement | null>>, hasMore: Readonly<Ref<boolean>>) {
    const nudging = ref(false)
    const reduceMotion = usePrefersReducedMotion()
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopListening: (() => void) | null = null

    watch(hasMore, more => {
        clearTimeout(timer)
        if (!more) return
        timer = setTimeout(() => {
            const {used, nudgedAt = 0} = read()
            if (used || reduceMotion.value || Date.now() - nudgedAt < NUDGE_EVERY) return
            remember({nudgedAt: Date.now()})
            nudging.value = true
        }, NUDGE_DELAY)
    }, {immediate: true})

    function onScroll() {
        if ((row.value?.scrollLeft ?? 0) < USED_DISTANCE) return
        clearTimeout(timer)
        nudging.value = false
        remember({used: true})
    }

    watch(row, element => {
        stopListening?.()
        stopListening = null
        if (!element) return
        element.addEventListener('scroll', onScroll, {passive: true})
        stopListening = () => element.removeEventListener('scroll', onScroll)
    }, {immediate: true, flush: 'post'})

    onBeforeUnmount(() => {
        clearTimeout(timer)
        stopListening?.()
    })

    return {nudging}
}
