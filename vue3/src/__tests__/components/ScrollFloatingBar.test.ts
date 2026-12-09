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
    it('is a bare bar at the bottom, in a slot that takes no room', () => {
        const w = mountFloating()

        expect(w.get('.scroll-floating-slot .chrome-bar--bottom.chrome-bar--bare .fab').text()).toBe('Ingredients')
        w.unmount()
    })

    it('goes out of the way as the page scrolls down and comes back as it scrolls up', async () => {
        const w = mountFloating()
        const bar = () => w.get('.chrome-bar')

        await scrollTo(300)
        expect(bar().classes()).toContain('chrome-bar--collapsed')

        await scrollTo(200)
        expect(bar().classes()).not.toContain('chrome-bar--collapsed')
        w.unmount()
    })
})
