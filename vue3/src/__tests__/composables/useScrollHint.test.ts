import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h, nextTick, ref} from 'vue'
import {mount} from '@vue/test-utils'
import {NUDGE_DELAY, useScrollHint} from '@/composables/useScrollHint'

const reduceMotion = vi.hoisted(() => ({value: false}))
vi.mock('@/composables/usePrefersReducedMotion', () => ({usePrefersReducedMotion: () => reduceMotion}))

const DAY = 24 * 60 * 60 * 1000

function mountHint(more = true) {
    const row = ref<HTMLElement | null>(null)
    const canScroll = ref(more)
    let hint!: ReturnType<typeof useScrollHint>
    const Row = defineComponent({
        setup() {
            hint = useScrollHint(row, canScroll)
            return () => h('div', {ref: row})
        },
    })
    const wrapper = mount(Row)
    const scrollTo = async (left: number) => {
        Object.defineProperty(row.value!, 'scrollLeft', {value: left, configurable: true})
        row.value!.dispatchEvent(new Event('scroll'))
        await nextTick()
    }
    return {wrapper, hint, scrollTo}
}

const wait = async () => {
    await nextTick()
    vi.advanceTimersByTime(NUDGE_DELAY)
}

describe('useScrollHint', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date(2027, 0, 10))
        window.localStorage.clear()
        reduceMotion.value = false
    })
    afterEach(() => vi.useRealTimers())

    it('nudges a row that has more to show, shortly after it appears', async () => {
        const {hint} = mountHint()
        expect(hint.nudging.value).toBe(false)
        await wait()
        expect(hint.nudging.value).toBe(true)
    })

    it('leaves a row that fits alone', async () => {
        const {hint} = mountHint(false)
        await wait()
        expect(hint.nudging.value).toBe(false)
    })

    it('nudges at most once a day', async () => {
        mountHint().wrapper
        await wait()
        const again = mountHint()
        await wait()
        expect(again.hint.nudging.value).toBe(false)

        vi.setSystemTime(Date.now() + DAY)
        const nextDay = mountHint()
        await wait()
        expect(nextDay.hint.nudging.value).toBe(true)
    })

    it('never nudges again once a row has been scrolled', async () => {
        const first = mountHint()
        await first.scrollTo(40)

        vi.setSystemTime(Date.now() + 7 * DAY)
        const later = mountHint()
        await wait()
        expect(later.hint.nudging.value).toBe(false)
    })

    it('does not move for people who asked for less motion', async () => {
        reduceMotion.value = true
        const {hint} = mountHint()
        await wait()
        expect(hint.nudging.value).toBe(false)
    })
})
