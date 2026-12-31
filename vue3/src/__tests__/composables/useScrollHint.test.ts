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
        // the row is listened to from the tick after it is mounted
        await nextTick()
        Object.defineProperty(row.value!, 'scrollLeft', {value: left, configurable: true})
        row.value!.dispatchEvent(new Event('scroll'))
        await nextTick()
    }
    return {wrapper, hint, scrollTo, row, canScroll}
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
        expect(JSON.parse(window.localStorage.getItem('TANDOOR_ROW_HINT')!)).toEqual({used: true})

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

    it('drops the pending nudge as soon as the row is scrolled', async () => {
        const {hint, scrollTo} = mountHint()
        await scrollTo(8)
        // forget that the row was scrolled, so only the dropped timer can keep it still
        window.localStorage.clear()
        await wait()

        expect(hint.nudging.value).toBe(false)
    })

    it('does not count a scroll of less than 8px as knowing that the row scrolls', async () => {
        const {hint, scrollTo} = mountHint()
        await scrollTo(7)
        await wait()
        expect(hint.nudging.value).toBe(true)
    })

    it('does not nudge a row that stops having more to show before the delay is over', async () => {
        const {hint, canScroll} = mountHint()
        vi.advanceTimersByTime(NUDGE_DELAY - 1)

        canScroll.value = false
        await nextTick()
        vi.advanceTimersByTime(NUDGE_DELAY)

        expect(hint.nudging.value).toBe(false)
    })

    it('stops listening to the row and drops the nudge when the component goes away', async () => {
        // a row the template does not own, so unmounting does not empty the ref
        const element = document.createElement('div')
        Object.defineProperty(element, 'scrollLeft', {value: 40, configurable: true})
        const row = ref<HTMLElement | null>(element)
        const wrapper = mount(defineComponent({setup() { useScrollHint(row, ref(true)); return () => h('span') }}))
        await nextTick()

        wrapper.unmount()
        element.dispatchEvent(new Event('scroll'))
        vi.advanceTimersByTime(NUDGE_DELAY)

        // neither the scroll nor the nudge was recorded
        expect(window.localStorage.getItem('TANDOOR_ROW_HINT')).toBeNull()
    })
})
