/**
 * useCurrentStep says which of the recipe's steps the reader is in: the one that crosses a band across the middle of the screen. Reading the
 * instructions of a step, that is the step whose ingredients are wanted; between steps (or above the first) the last one stays.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h, nextTick, ref} from 'vue'
import {mount} from '@vue/test-utils'
import {useCurrentStep} from '@/composables/useCurrentStep'

let callback: (entries: any[]) => void
let options: any
let observed: Element[]
const disconnect = vi.fn()

class FakeObserver {
    constructor(cb: (entries: any[]) => void, opts: any) {
        callback = cb
        options = opts
        observed = []
    }
    observe(element: Element) { observed.push(element) }
    disconnect = disconnect
    unobserve() {}
}

function mountCurrent(count = 3) {
    const elements = ref<(HTMLElement | null)[]>(Array.from({length: count}, () => document.createElement('div')))
    let current!: ReturnType<typeof useCurrentStep>['current']
    const Probe = defineComponent({
        setup() {
            current = useCurrentStep(elements).current
            return () => h('span')
        },
    })
    const wrapper = mount(Probe)
    return {wrapper, elements, current}
}

const crossing = (element: Element, isIntersecting = true) => ({target: element, isIntersecting})

beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    disconnect.mockClear()
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('useCurrentStep', () => {
    it('starts at the first step and watches a band across the middle of the screen', async () => {
        const {elements, current} = mountCurrent()
        await nextTick()

        expect(current.value).toBe(0)
        expect(observed).toEqual(elements.value)
        expect(options.rootMargin).toMatch(/^-\d+% 0px -\d+% 0px$/)
        expect(options.rootMargin).toBe('-40% 0px -55% 0px')
    })

    it('is the step that crosses the band', async () => {
        const {elements, current} = mountCurrent()
        await nextTick()

        callback([crossing(elements.value[2]!)])
        expect(current.value).toBe(2)

        callback([crossing(elements.value[1]!)])
        expect(current.value).toBe(1)
    })

    it('stays on the last step between two steps, when nothing crosses the band', async () => {
        const {elements, current} = mountCurrent()
        await nextTick()
        callback([crossing(elements.value[1]!)])

        callback([crossing(elements.value[1]!, false)])

        expect(current.value).toBe(1)
    })

    it('watches the steps again when they change, and stops when it is unmounted', async () => {
        const {wrapper, elements} = mountCurrent(2)
        await nextTick()
        const first = [...observed]

        elements.value = [document.createElement('div'), document.createElement('div'), document.createElement('div')]
        await nextTick()
        expect(observed).toHaveLength(3)
        expect(observed).not.toEqual(first)

        wrapper.unmount()
        expect(disconnect).toHaveBeenCalled()
    })

    it('leaves out a step that is not rendered', async () => {
        const {elements} = mountCurrent(2)
        await nextTick()
        const [first, last] = [document.createElement('div'), document.createElement('div')]

        elements.value = [first, null, last]
        await nextTick()

        expect(observed).toEqual([first, last])
    })

    it('keeps the current step when something that is not one of the steps crosses the band', async () => {
        const {elements, current} = mountCurrent()
        await nextTick()
        callback([crossing(elements.value[2]!)])

        callback([crossing(document.createElement('div'))])

        expect(current.value).toBe(2)
    })

    it('stays on the first step, without an error, where the browser cannot watch', async () => {
        vi.stubGlobal('IntersectionObserver', undefined)
        let current!: ReturnType<typeof useCurrentStep>['current']
        const elements = ref<(HTMLElement | null)[]>([document.createElement('div')])

        // (a Vue error fails the test through the tracker in vitest.setup.dom.ts)
        mount(defineComponent({setup() { current = useCurrentStep(elements).current; return () => h('span') }}))
        await nextTick()

        expect(current.value).toBe(0)
    })
})
