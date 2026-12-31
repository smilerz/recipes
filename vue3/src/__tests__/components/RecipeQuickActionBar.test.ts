/**
 * RecipeQuickActionBar is the recipe view's bar for a phone: once the recipe's name row (with its menu) has scrolled away, a bar brings back the
 * actions used while cooking, as labelled buttons, with the recipe's name under them as a quiet caption (tapping it goes back to the top).
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import RecipeQuickActionBar from '@/components/display/RecipeQuickActionBar.vue'
import {setTestDisplay} from '../testDisplay'
import {makePageScroller, removeScroller} from '../scrollContainer'

let callback: (entries: any[]) => void
class FakeObserver {
    constructor(cb: (entries: any[]) => void) { callback = cb }
    observe() {}
    disconnect() {}
    unobserve() {}
}
const ABOVE = {isIntersecting: false, boundingClientRect: {bottom: 20}, rootBounds: {top: 56}}
const IN_VIEW = {isIntersecting: true, boundingClientRect: {bottom: 100}, rootBounds: {top: 56}}

function mountBar() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})
    return mount(RecipeQuickActionBar, {
        props: {target: document.createElement('div'), recipe: {id: 7, name: '100 Year Punch'} as any, servings: 4},
        attachTo: document.body,
        global: {
            plugins: [i18n],
            stubs: {RecipeContextMenu: {props: ['recipe', 'servings', 'context'], emits: ['update:recipe'], template: '<div class="stub-menu" :data-context="context"/>'}},
        },
    })
}

beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    setTestDisplay({mobileBreakpoint: 9999})
    makePageScroller()
})

afterEach(() => {
    vi.unstubAllGlobals()
    removeScroller()
})

describe('RecipeQuickActionBar', () => {
    it('is not there while the name row is in view', async () => {
        const w = mountBar()
        callback([IN_VIEW])
        await flushPromises()
        expect(w.find('[data-test="recipe-quick-actions"]').exists()).toBe(false)
        w.unmount()
    })

    it('has the actions (the menu in its bar mode) and the name under them once the name row has scrolled away', async () => {
        const w = mountBar()
        callback([ABOVE])
        await flushPromises()

        expect(w.get('.stub-menu').attributes('data-context')).toBe('bar')
        const menu = w.findComponent('.stub-menu') as any
        expect(menu.props('recipe')).toMatchObject({id: 7, name: '100 Year Punch'})
        expect(menu.props('servings')).toBe(4)
        expect(w.get('[data-test="quick-title"]').text()).toBe('100 Year Punch')
        w.unmount()
    })

    it('goes back to the top when the name is tapped', async () => {
        const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
        const w = mountBar()
        callback([ABOVE])
        await flushPromises()

        await w.get('[data-test="quick-title"]').trigger('click')

        expect(scrollTo).toHaveBeenCalledWith({top: 0, behavior: 'smooth'})
        scrollTo.mockRestore()
        w.unmount()
    })

    it('passes on a change the menu makes to the recipe', async () => {
        const w = mountBar()
        callback([ABOVE])
        await flushPromises()

        ;(w.findComponent('.stub-menu') as any).vm.$emit('update:recipe', {id: 7, name: 'Renamed'})

        expect(w.emitted('update:recipe')![0]).toEqual([{id: 7, name: 'Renamed'}])
        expect(w.emitted('update:recipe')).toHaveLength(1)
        w.unmount()
    })
})
