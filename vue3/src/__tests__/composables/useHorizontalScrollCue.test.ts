/**
 * useHorizontalScrollCue says whether a horizontally scrolling row has more to show on its left or its right, so the row can make it obvious
 * that it scrolls (a fade and a button on the clipped side), and scrolls it by one step.
 * jsdom has no layout, so the row reports the sizes and the position a browser would.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h, nextTick, ref} from 'vue'
import {mount} from '@vue/test-utils'
import {useHorizontalScrollCue} from '@/composables/useHorizontalScrollCue'

let left = 0
function sizedRow(scrollWidth: number, clientWidth: number): HTMLElement {
    left = 0
    const row = document.createElement('div')
    document.body.appendChild(row)
    Object.defineProperty(row, 'scrollWidth', {configurable: true, get: () => scrollWidth})
    Object.defineProperty(row, 'clientWidth', {configurable: true, get: () => clientWidth})
    Object.defineProperty(row, 'scrollLeft', {configurable: true, get: () => left, set: (v: number) => { left = v }})
    return row
}

function mountCue(row: HTMLElement) {
    let cue!: ReturnType<typeof useHorizontalScrollCue>
    const Probe = defineComponent({
        setup() {
            const el = ref<HTMLElement | null>(row)
            cue = useHorizontalScrollCue(el)
            return () => h('span')
        },
    })
    const wrapper = mount(Probe)
    return {wrapper, cue}
}

async function scrollTo(row: HTMLElement, x: number) {
    left = x
    row.dispatchEvent(new Event('scroll'))
    await nextTick()
}

afterEach(() => {
    document.body.innerHTML = ''
})

describe('useHorizontalScrollCue', () => {
    it('has nothing to show on either side when the row fits', () => {
        const {cue} = mountCue(sizedRow(300, 300))
        expect(cue.canScrollLeft.value).toBe(false)
        expect(cue.canScrollRight.value).toBe(false)
    })

    it('has more to the right at the start, more to the left at the end, and both in the middle', async () => {
        const row = sizedRow(800, 300)
        const {cue} = mountCue(row)
        expect([cue.canScrollLeft.value, cue.canScrollRight.value]).toEqual([false, true])

        await scrollTo(row, 200)
        expect([cue.canScrollLeft.value, cue.canScrollRight.value]).toEqual([true, true])

        await scrollTo(row, 500)
        expect([cue.canScrollLeft.value, cue.canScrollRight.value]).toEqual([true, false])
    })

    it('scrolls by most of a screen of the row, either way', () => {
        const row = sizedRow(800, 300)
        const scrollTo = vi.fn()
        ;(row as any).scrollTo = scrollTo
        const {cue} = mountCue(row)

        cue.scrollStep(1)
        expect(scrollTo).toHaveBeenLastCalledWith({left: 240, behavior: 'smooth'})
        cue.scrollStep(-1)
        expect(scrollTo).toHaveBeenLastCalledWith({left: -240, behavior: 'smooth'})
    })
})
