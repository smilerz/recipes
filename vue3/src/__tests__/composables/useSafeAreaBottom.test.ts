import {afterEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {defineComponent, h, nextTick} from 'vue'
import {useSafeAreaBottom} from '@/composables/useSafeAreaBottom'

// jsdom does not know env(safe-area-inset-bottom), so the probe's computed padding is what the test sets
function mockInset(px: number) {
    const real = window.getComputedStyle.bind(window)
    return vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => {
        const style = real(el, pseudo)
        return new Proxy(style, {get: (target, prop) => (prop === 'paddingBottom' ? `${px}px` : (target as any)[prop])})
    })
}

function mountWithInset() {
    let height: any
    const wrapper = mount(defineComponent({setup() { height = useSafeAreaBottom(); return () => h('div') }}), {attachTo: document.body})
    return {wrapper, height}
}

afterEach(() => vi.restoreAllMocks())

describe('useSafeAreaBottom', () => {
    it('is 0 on a screen that keeps no strip for itself', async () => {
        const {wrapper, height} = mountWithInset()
        await nextTick()
        expect(height.value).toBe(0)
        wrapper.unmount()
    })

    it("reads the height of the device's bottom strip (an iPhone's home indicator)", async () => {
        mockInset(34)
        const {wrapper, height} = mountWithInset()
        await nextTick()
        expect(height.value).toBe(34)
        wrapper.unmount()
    })

    it('reads it again when the screen turns', async () => {
        const spy = mockInset(34)
        const {wrapper, height} = mountWithInset()
        await nextTick()
        spy.mockRestore()
        mockInset(21)
        window.dispatchEvent(new Event('orientationchange'))
        await nextTick()
        expect(height.value).toBe(21)
        wrapper.unmount()
    })

    // an iPhone home-screen app can report 0 at launch and give the strip its height afterwards, with no resize to say so
    it('reads it again when the strip changes size on its own', async () => {
        let changed = () => {}
        const observe = vi.fn()
        const disconnect = vi.fn()
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback: () => void) { changed = callback }
            observe = observe
            disconnect = disconnect
        })
        const spy = mockInset(0)
        const {wrapper, height} = mountWithInset()
        await nextTick()
        spy.mockRestore()
        mockInset(34)
        changed()
        expect(height.value).toBe(34)
        // the padding is what changes, so it is the border box that has to be watched
        expect(observe).toHaveBeenCalledWith(document.querySelector('[data-safe-area="bottom"]'), {box: 'border-box'})
        wrapper.unmount()
        expect(disconnect).toHaveBeenCalled()
        vi.unstubAllGlobals()
    })

    it("measures the element itself where the style gives no number back", async () => {
        const real = window.getComputedStyle.bind(window)
        vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => new Proxy(real(el, pseudo), {
            get: (target, prop) => (prop === 'paddingBottom' ? 'env(safe-area-inset-bottom, 0px)' : (target as any)[prop]),
        }))
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(34)
        const {wrapper, height} = mountWithInset()
        await nextTick()
        expect(height.value).toBe(34)
        wrapper.unmount()
    })

    it('leaves nothing behind when the app goes away', () => {
        const before = document.body.children.length
        const {wrapper} = mountWithInset()
        wrapper.unmount()
        expect(document.body.children.length).toBe(before)
    })

    it('reads it again when the window is resized', async () => {
        const spy = mockInset(34)
        const {wrapper, height} = mountWithInset()
        await nextTick()
        spy.mockRestore()
        mockInset(12)
        window.dispatchEvent(new Event('resize'))
        expect(height.value).toBe(12)
        wrapper.unmount()
    })

    it.each(['resize', 'orientationchange'])('no longer reads it on %s once the component is gone', async (type) => {
        mockInset(34)
        const {wrapper, height} = mountWithInset()
        await nextTick()

        wrapper.unmount()
        window.dispatchEvent(new Event(type))

        // a listener left behind would measure with no probe and set 0
        expect(height.value).toBe(34)
    })
})
