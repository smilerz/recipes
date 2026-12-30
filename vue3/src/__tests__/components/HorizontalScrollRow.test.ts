/**
 * HorizontalScrollRow is a row that scrolls sideways and shows that it does: the side that is clipped fades out, with the next item
 * peeking. A row that fits has no fade, and neither has a side with nothing more to show.
 */
import {afterEach, describe, expect, it} from 'vitest'
import {nextTick} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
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
        // not on the outer element as well, which only carries the fades
        expect(wrapper.classes()).not.toContain('my-row')
        expect(wrapper.attributes('role')).toBeUndefined()
    })

    it('has no fade when everything fits', async () => {
        const {wrapper} = mountRow(300, 300)
        await nextTick()
        expect(wrapper.classes()).not.toContain('horizontal-scroll-row--more-right')
        expect(wrapper.classes()).not.toContain('horizontal-scroll-row--more-left')
    })

    // the fade and the next item peeking are the cue; a button over the row covered the item under it
    it('fades the side with more to show, with no button over the content', async () => {
        const {wrapper, scroller} = mountRow(800, 300)
        await nextTick()
        expect(wrapper.classes()).toContain('horizontal-scroll-row--more-right')
        expect(wrapper.classes()).not.toContain('horizontal-scroll-row--more-left')
        expect(wrapper.findAll('button').map(b => b.text())).toEqual(['A', 'B'])

        left = 200
        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        expect(wrapper.classes()).toContain('horizontal-scroll-row--more-left')
    })
})

// an edge that falls between two items shows nothing of the next one: the gaps widen until one is cut
describe('HorizontalScrollRow keeps part of the next item showing', () => {
    it('widens the gaps when the edge falls between two items', async () => {
        const {wrapper, scroller} = mountRow(300, 200)
        wrapper.findAll('.item').forEach((item, index) => {
            Object.defineProperty(item.element, 'offsetLeft', {configurable: true, get: () => index * 100})
            Object.defineProperty(item.element, 'offsetWidth', {configurable: true, get: () => 100})
        })
        // an item arriving lays the row out again
        const third = document.createElement('button')
        Object.defineProperty(third, 'offsetLeft', {configurable: true, get: () => 200})
        Object.defineProperty(third, 'offsetWidth', {configurable: true, get: () => 100})
        scroller.appendChild(third)
        // the row watches its content with a MutationObserver, whose callback is a microtask: no timer to wait for
        await flushPromises()

        expect(parseFloat(scroller.style.columnGap)).toBeGreaterThan(0)
        wrapper.unmount()
    })
})
