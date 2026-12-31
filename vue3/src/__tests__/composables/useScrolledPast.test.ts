/**
 * useScrolledPast says whether an element has been scrolled off the top of the screen (not merely not reached yet, which is below it). A button
 * that brings back the ingredients of a step is of no use until the first ones have gone.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h, nextTick, ref} from 'vue'
import {mount} from '@vue/test-utils'
import {useScrolledPast} from '@/composables/useScrolledPast'

class FakeObserver {
    static instances: FakeObserver[] = []
    targets: Element[] = []
    disconnected = false
    constructor(public cb: (entries: any[]) => void, public opts?: any) {
        FakeObserver.instances.push(this)
    }
    observe(element: Element) { this.targets.push(element) }
    disconnect() { this.disconnected = true }
    unobserve() {}
}

const live = () => FakeObserver.instances.filter(o => !o.disconnected).at(-1)!
// the window below the app bar: from 56 to 664
const rootBounds = {top: 56, bottom: 664}
const report = (state: 'above' | 'below' | 'on') => live().cb([{
    isIntersecting: state === 'on',
    boundingClientRect: state === 'above' ? {top: -400, bottom: 20} : state === 'below' ? {top: 800, bottom: 1100} : {top: 100, bottom: 300},
    rootBounds,
}])

function mountPast(target: HTMLElement | null = document.createElement('div'), inset?: () => {top: number, bottom: number}) {
    const element = ref<HTMLElement | null>(target)
    let past!: ReturnType<typeof useScrolledPast>
    const Probe = defineComponent({
        setup() {
            past = useScrolledPast(element, inset)
            return () => h('span')
        },
    })
    const wrapper = mount(Probe)
    return {wrapper, element, past: () => past.value}
}

beforeEach(() => {
    FakeObserver.instances = []
    vi.stubGlobal('IntersectionObserver', FakeObserver)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('useScrolledPast', () => {
    it('has not been scrolled past to begin with', async () => {
        const {past} = mountPast()
        await nextTick()

        expect(past()).toBe(false)
    })

    it('has been when the element is off the top of the screen', async () => {
        const {past} = mountPast()
        await nextTick()

        report('above')

        expect(past()).toBe(true)
    })

    // an element still to come is off the screen too, but it has not been scrolled off
    it('has not been when the element is still below the screen', async () => {
        const {past} = mountPast()
        await nextTick()

        report('below')

        expect(past()).toBe(false)
    })

    it('has not been while the element is on the screen, also when scrolling back up to it', async () => {
        const {past} = mountPast()
        await nextTick()

        report('above')
        report('on')

        expect(past()).toBe(false)
    })

    it('does not count the part of the screen that a bar covers', async () => {
        mountPast(document.createElement('div'), () => ({top: 56, bottom: 0}))
        await nextTick()

        expect(live().opts.rootMargin).toBe('-56px 0px 0px 0px')
    })

    it('has not been without an element', async () => {
        const {past} = mountPast(null)
        await nextTick()

        expect(past()).toBe(false)
        expect(FakeObserver.instances.filter(o => !o.disconnected)).toHaveLength(0)
    })

    it('watches a new element when it changes, and lets go of the old', async () => {
        const {element, past} = mountPast()
        await nextTick()
        const first = live()
        report('above')

        element.value = document.createElement('div')
        await nextTick()

        expect(first.disconnected).toBe(true)
        expect(live().targets).toEqual([element.value])
        expect(past()).toBe(false)
    })

    // (nothing to ask the browser: what depends on it stays available)
    it('has been where the browser cannot say', async () => {
        vi.stubGlobal('IntersectionObserver', undefined)
        const {past} = mountPast()
        await nextTick()

        expect(past()).toBe(true)
    })

    it('stops watching when the component goes', async () => {
        const {wrapper} = mountPast()
        await nextTick()
        const observer = live()

        wrapper.unmount()

        expect(observer.disconnected).toBe(true)
    })
})

describe('useScrolledPast without root bounds', () => {
    // a browser gives no rootBounds for a target in a cross-origin frame: the top of the screen is then 0
    it.each([[-5, true], [0, true], [20, false]])('takes the top of the screen as 0: bottom edge at %i is past = %s', async (bottom, expected) => {
        const {past} = mountPast()
        await nextTick()

        live().cb([{isIntersecting: false, boundingClientRect: {top: bottom - 400, bottom}, rootBounds: null}])

        expect(past()).toBe(expected)
    })
})
