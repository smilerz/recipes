/**
 * ScrollFloatingBar holds a floating button at the bottom of a page, which follows the scroll like the bars (out of the way going down, back going
 * up) but has nothing drawn around it. It sits in a slot that takes no room, so it neither pushes the content nor leaves a gap at the end.
 */
import {afterEach, beforeEach, describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import ScrollFloatingBar from '@/components/common/ScrollFloatingBar.vue'
import {setTestDisplay} from '../testDisplay'
import {makePageScroller, removeScroller, scrollTo} from '../scrollContainer'

function mountFloating() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})
    return mount(ScrollFloatingBar, {
        slots: {default: '<button class="fab">Ingredients</button>'},
        attachTo: document.body,
        global: {plugins: [i18n]},
    })
}

beforeEach(() => {
    setTestDisplay({mobileBreakpoint: 9999})
    makePageScroller()
})

afterEach(() => {
    removeScroller()
})

describe('ScrollFloatingBar', () => {
    it('is a slot at the bottom of the page that takes no room', () => {
        const w = mountFloating()

        expect(w.get('.scroll-floating-slot .fab').text()).toBe('Ingredients')
        w.unmount()
    })

    // it is the only way to what it opens: hidden while scrolling down, it was gone by the second step
    it('stays as the page scrolls down', async () => {
        const w = mountFloating()

        await scrollTo(300)

        expect(w.find('.chrome-bar--collapsed').exists()).toBe(false)
        expect(w.find('.fab').exists()).toBe(true)
        w.unmount()
    })
})
