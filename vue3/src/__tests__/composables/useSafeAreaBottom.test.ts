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
