/**
 * ScrollFloatingBar holds a floating button at the bottom of a page, which follows the scroll like the bars (out of the way going down, back going
 * up) but has nothing drawn around it. It sits in a slot that takes no room, so it neither pushes the content nor leaves a gap at the end.
 */
import {afterEach, beforeEach, describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createI18n} from 'vue-i18n'
import ScrollFloatingBar from '@/components/common/ScrollFloatingBar.vue'
import {setTestDisplay} from '../testDisplay'
import {makePageScroller, removeScroller, scrollTo} from '../scrollContainer'
import {bottomNavOffset} from '@/composables/useScrollChrome'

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
    bottomNavOffset.value = 0
})

describe('ScrollFloatingBar', () => {
    it('is a slot at the bottom of the page that takes no room', () => {
        const w = mountFloating()

        expect(w.get('.scroll-floating-slot .fab').text()).toBe('Ingredients')
        // nothing is drawn around it: the slot holds the button and no bar
        expect(w.get('.scroll-floating-slot').element.children).toHaveLength(1)
        expect(w.get('.scroll-floating-slot').element.firstElementChild).toBe(w.get('.fab').element)
        // jsdom does not lay out, so the rule that fixes it to the bottom without taking room is what can be checked
        const source = readFileSync(resolve(__dirname, '../../components/common/ScrollFloatingBar.vue'), 'utf8')
        const rule = source.match(/\.scroll-floating-slot \{([^}]*)\}/)?.[1]
        expect(rule).toContain('position: fixed;')
        expect(rule).toContain('height: 0;')
        expect(w.find('.chrome-bar').exists()).toBe(false)
        w.unmount()
    })

    // it is on the row of the navigation's own small button: where the navigation was it drops down to it, where it is it stays above it
    it('follows the navigation down when it has moved off the screen', () => {
        bottomNavOffset.value = 56
        const w = mountFloating()

        expect(w.get('.scroll-floating-slot').attributes('style')).toContain('--floating-nav-offset: 56px')
        w.unmount()
    })

    it('stays above the navigation while it is there', () => {
        const w = mountFloating()

        expect(w.get('.scroll-floating-slot').attributes('style') ?? '').not.toContain('--floating-nav-offset')
        w.unmount()
    })

    // it is the only way to what it opens: hidden while scrolling down, it was gone by the second step
    it('stays as the page scrolls down', async () => {
        const w = mountFloating()

        await scrollTo(300)

        expect(w.find('.chrome-bar--collapsed').exists()).toBe(false)
        expect(w.find('.fab').exists()).toBe(true)
        // it is in no bar that could take it away, and nothing moves or hides it
        expect(w.find('.chrome-bar').exists()).toBe(false)
        expect(w.get('.fab').isVisible()).toBe(true)
        expect(w.get('.scroll-floating-slot').attributes('style')).toBeUndefined()
        w.unmount()
    })
})
