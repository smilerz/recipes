/**
 * useHorizontalScrollCue says whether a horizontally scrolling row has more to show on its left or its right, so the row can make it obvious
 * that it scrolls (a fade and a button on the clipped side), and scrolls it by one step.
 * jsdom has no layout, so the row reports the sizes and the position a browser would.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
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

    /** items as a browser would lay them out: jsdom gives every element a width of 0 */
    function addItem(row: HTMLElement, itemLeft: number, width: number) {
        const item = document.createElement('span')
        Object.defineProperty(item, 'offsetLeft', {configurable: true, get: () => itemLeft})
        Object.defineProperty(item, 'offsetWidth', {configurable: true, get: () => width})
        row.appendChild(item)
        return item
    }

    let styleSpy: {mockRestore(): void} | undefined
    afterEach(() => styleSpy?.mockRestore())

    it('widens the gaps so the clipped side cuts through an item, on top of the gap the row has', () => {
        // the edge at 300 falls between the second item (ends at 300) and the third: the second is pushed 16px past it, over one gap
        const row = sizedRow(450, 300)
        // the row's own gap comes from a class, which jsdom does not compute
        const real = window.getComputedStyle.bind(window)
        styleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation(el => (el === row ? {columnGap: '8px'} as CSSStyleDeclaration : real(el)))
        addItem(row, 0, 150)
        addItem(row, 150, 150)
        addItem(row, 300, 150)

        mountCue(row)

        expect(row.style.getPropertyValue('column-gap')).toBe('24px')
        expect(row.style.getPropertyPriority('column-gap')).toBe('important')
    })

    it('has nothing to show on either side without a row', () => {
        let cue!: ReturnType<typeof useHorizontalScrollCue>
        const row = ref<HTMLElement | null>(sizedRow(800, 300))
        mount(defineComponent({setup() { cue = useHorizontalScrollCue(row); return () => h('span') }}))
        left = 200
        row.value!.dispatchEvent(new Event('scroll'))
        expect([cue.canScrollLeft.value, cue.canScrollRight.value]).toEqual([true, true])

        row.value = null

        return nextTick().then(() => expect([cue.canScrollLeft.value, cue.canScrollRight.value]).toEqual([false, false]))
    })

    describe('watching the row', () => {
        let resized: () => void
        let mutated: (records: {addedNodes: Node[]}[]) => void
        const observed: Node[] = []
        const resizeDisconnect = vi.fn()
        const mutationDisconnect = vi.fn()
        const mutationObserve = vi.fn()

        beforeEach(() => {
            observed.length = 0
            resizeDisconnect.mockClear()
            mutationDisconnect.mockClear()
            mutationObserve.mockClear()
            vi.stubGlobal('ResizeObserver', class {
                constructor(cb: () => void) { resized = cb }
                observe(node: Node) { observed.push(node) }
                disconnect = resizeDisconnect
            })
            vi.stubGlobal('MutationObserver', class {
                constructor(cb: (records: {addedNodes: Node[]}[]) => void) { mutated = cb }
                observe = mutationObserve
                disconnect = mutationDisconnect
            })
        })
        afterEach(() => vi.unstubAllGlobals())

        it('measures again when the row or an item in it changes size', () => {
            let scrollWidth = 300
            const row = sizedRow(300, 300)
            Object.defineProperty(row, 'scrollWidth', {configurable: true, get: () => scrollWidth})
            const item = addItem(row, 0, 100)
            const {cue} = mountCue(row)
            expect(observed).toEqual([row, item])
            expect(cue.canScrollRight.value).toBe(false)

            scrollWidth = 800
            resized()

            expect(cue.canScrollRight.value).toBe(true)
        })

        it('watches the size of an item that is added later, and measures again', () => {
            let scrollWidth = 300
            const row = sizedRow(300, 300)
            Object.defineProperty(row, 'scrollWidth', {configurable: true, get: () => scrollWidth})
            const {cue} = mountCue(row)

            scrollWidth = 800
            const added = addItem(row, 300, 500)
            expect(mutationObserve).toHaveBeenCalledWith(row, {childList: true})
            mutated([{addedNodes: [added]}])

            expect(observed).toContain(added)
            expect(cue.canScrollRight.value).toBe(true)
        })

        it('stops watching and listening when the component goes away', () => {
            const row = sizedRow(800, 300)
            const {wrapper, cue} = mountCue(row)
            resizeDisconnect.mockClear()
            mutationDisconnect.mockClear()

            wrapper.unmount()
            left = 200
            row.dispatchEvent(new Event('scroll'))

            expect(resizeDisconnect).toHaveBeenCalledTimes(1)
            expect(mutationDisconnect).toHaveBeenCalledTimes(1)
            expect(cue.canScrollLeft.value).toBe(false)
        })
    })
})
