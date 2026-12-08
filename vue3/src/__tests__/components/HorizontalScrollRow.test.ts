/**
 * HorizontalScrollRow is a row that scrolls sideways and shows that it does: a fade and a button on the side that is clipped. The fade
 * and the button are gone when the row fits, and a side with nothing more to show has none.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {nextTick} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import HorizontalScrollRow from '@/components/common/HorizontalScrollRow.vue'

let left = 0
function mountRow(scrollWidth: number, clientWidth: number) {
    left = 0
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(HorizontalScrollRow, {
        slots: {default: '<button class="item">A</button><button class="item">B</button>'},
        attrs: {class: 'my-row', role: 'toolbar'},
        attachTo: document.body,
        global: {plugins: [i18n]},
    })
    const scroller = wrapper.get('.horizontal-scroll-row__scroller').element as HTMLElement
    Object.defineProperty(scroller, 'scrollWidth', {configurable: true, get: () => scrollWidth})
    Object.defineProperty(scroller, 'clientWidth', {configurable: true, get: () => clientWidth})
    Object.defineProperty(scroller, 'scrollLeft', {configurable: true, get: () => left, set: (v: number) => { left = v }})
    scroller.dispatchEvent(new Event('scroll'))
    return {wrapper, scroller}
}

afterEach(() => {
    document.body.innerHTML = ''
})

describe('HorizontalScrollRow', () => {
    it('shows its content, and puts the classes and role it is given on the scrolling element', async () => {
        const {wrapper} = mountRow(300, 300)
        await nextTick()
        expect(wrapper.findAll('.item')).toHaveLength(2)
        expect(wrapper.get('.horizontal-scroll-row__scroller').classes()).toContain('my-row')
        expect(wrapper.get('.horizontal-scroll-row__scroller').attributes('role')).toBe('toolbar')
    })

    it('has no fade and no button when everything fits', async () => {
        const {wrapper} = mountRow(300, 300)
        await nextTick()
        expect(wrapper.classes()).not.toContain('horizontal-scroll-row--more-right')
        expect(wrapper.find('[data-test="scroll-right"]').exists()).toBe(false)
        expect(wrapper.find('[data-test="scroll-left"]').exists()).toBe(false)
    })

    it('fades and offers a button on the right while there is more to the right, and on the left once scrolled', async () => {
        const {wrapper, scroller} = mountRow(800, 300)
        await nextTick()
        expect(wrapper.classes()).toContain('horizontal-scroll-row--more-right')
        expect(wrapper.find('[data-test="scroll-right"]').exists()).toBe(true)
        expect(wrapper.find('[data-test="scroll-left"]').exists()).toBe(false)

        left = 200
        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        expect(wrapper.classes()).toContain('horizontal-scroll-row--more-left')
        expect(wrapper.find('[data-test="scroll-left"]').exists()).toBe(true)
    })

    it('scrolls one step when its button is tapped', async () => {
        const {wrapper, scroller} = mountRow(800, 300)
        const scrollTo = vi.fn()
        ;(scroller as any).scrollTo = scrollTo
        await nextTick()

        await wrapper.get('[data-test="scroll-right"]').trigger('click')

        expect(scrollTo).toHaveBeenCalledWith({left: 240, behavior: 'smooth'})
    })
})
