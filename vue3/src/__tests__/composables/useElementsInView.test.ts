/**
 * useElementsInView says whether any of some elements is on the screen at all (not only the one the reader is in). A button that is there for
 * the reading of the steps is shown while a step is in view, and goes when the reader has passed the last one or has not reached the first.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h, nextTick, ref} from 'vue'
import {mount} from '@vue/test-utils'
import {barsCoverage, lowerHalf, useElementsInView} from '@/composables/useElementsInView'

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
const report = (target: Element, isIntersecting: boolean) => live().cb([{target, isIntersecting}])

function mountInView(count = 3, inset?: () => {top: number, bottom: number}) {
    const elements = ref<(HTMLElement | null)[]>(Array.from({length: count}, () => document.createElement('div')))
    let inView!: ReturnType<typeof useElementsInView>
    const Probe = defineComponent({
        setup() {
            inView = useElementsInView(elements, inset)
            return () => h('span')
        },
    })
    const wrapper = mount(Probe)
    return {wrapper, elements, inView: () => inView.value}
}

beforeEach(() => {
    FakeObserver.instances = []
    vi.stubGlobal('IntersectionObserver', FakeObserver)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('useElementsInView', () => {
    it('is not in view until one of the elements is', async () => {
        const {inView} = mountInView()
        await nextTick()

        expect(inView()).toBe(false)
    })

    it('watches every element', async () => {
        const {elements} = mountInView()
        await nextTick()

        expect(live().targets).toEqual(elements.value)
    })

    it('is in view while any element is, and not when the last has left', async () => {
        const {elements, inView} = mountInView()
        await nextTick()

        report(elements.value[0]!, true)
        expect(inView()).toBe(true)

        report(elements.value[1]!, true)
        report(elements.value[0]!, false)
        expect(inView()).toBe(true)

        report(elements.value[1]!, false)
        expect(inView()).toBe(false)
    })

    it('watches the new elements when they change, and lets go of the old', async () => {
        const {elements, inView} = mountInView(2)
        await nextTick()
        const first = live()
        report(elements.value[0]!, true)

        elements.value = [document.createElement('div')]
        await nextTick()

        expect(first.disconnected).toBe(true)
        expect(live().targets).toEqual(elements.value)
        expect(inView()).toBe(false)
    })

    // (what a bar covers is not the screen: an element under the app bar is not one the reader sees)
    it('does not count the part of the screen that a bar covers', async () => {
        mountInView(2, () => ({top: 56, bottom: 56}))
        await nextTick()

        expect(live().opts.rootMargin).toBe('-56px 0px -56px 0px')
    })

    it('watches the whole screen when nothing covers it', async () => {
        mountInView(2)
        await nextTick()

        expect(live().opts?.rootMargin ?? '0px').toMatch(/^-?0px 0px -?0px 0px$|^0px$/)
        expect(live().opts.rootMargin).toBe('0px 0px 0px 0px')
    })

    it('watches again when what is covered changes (the navigation goes off the screen)', async () => {
        const covered = ref({top: 56, bottom: 56})
        mountInView(2, () => covered.value)
        await nextTick()
        const first = live()

        covered.value = {top: 56, bottom: 0}
        await nextTick()

        expect(first.disconnected).toBe(true)
        expect(live().opts.rootMargin).toBe('-56px 0px 0px 0px')
    })

    // (nothing to ask the browser: the button stays rather than never showing)
    it('is in view where the browser cannot say', async () => {
        vi.stubGlobal('IntersectionObserver', undefined)
        const {inView} = mountInView()
        await nextTick()

        expect(inView()).toBe(true)
    })

    it('stops watching when the component goes', async () => {
        const {wrapper} = mountInView()
        await nextTick()
        const observer = live()

        wrapper.unmount()

        expect(observer.disconnected).toBe(true)
    })
})

describe('barsCoverage', () => {
    // (the layout sets its sizes on the main area, not on the page: they are read from an element in it)
    const host = (style: string) => {
        const main = document.createElement('main')
        main.setAttribute('style', style)
        const inner = document.createElement('div')
        main.appendChild(inner)
        document.body.appendChild(main)
        return inner
    }

    it('is what the app bar and the bottom navigation cover, read from the layout around the element', () => {
        expect(barsCoverage(host('--v-layout-top: 56px; --v-layout-bottom: 56px'), 0)).toEqual({top: 56, bottom: 56})
    })

    it('has nothing covered at the bottom while the navigation is off the screen', () => {
        expect(barsCoverage(host('--v-layout-top: 56px; --v-layout-bottom: 56px'), 56)).toEqual({top: 56, bottom: 0})
    })

    it('never covers less than nothing at the bottom, when the navigation has moved further than it is high', () => {
        expect(barsCoverage(host('--v-layout-top: 56px; --v-layout-bottom: 56px'), 80)).toEqual({top: 56, bottom: 0})
    })

    it('covers nothing where there is no layout', () => {
        expect(barsCoverage(host(''), 0)).toEqual({top: 0, bottom: 0})
    })
})

describe('lowerHalf', () => {
    // (once only the upper half of the screen is the end of something, the reader is in what follows it)
    it('covers the upper half of what the reader sees, below what the bars cover', () => {
        expect(lowerHalf({top: 56, bottom: 56}, 664)).toEqual({top: 56 + 276, bottom: 56})
    })

    it('keeps what is covered at the bottom', () => {
        expect(lowerHalf({top: 56, bottom: 0}, 600).bottom).toBe(0)
    })

    it('covers nothing more where nothing is left to see', () => {
        expect(lowerHalf({top: 400, bottom: 300}, 600).top).toBe(400)
    })
})
