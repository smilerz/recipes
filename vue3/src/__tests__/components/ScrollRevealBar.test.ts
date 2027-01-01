/**
 * ScrollRevealBar is a bar that does not exist at rest: it is added once an element of the page (its head) has scrolled out of view above, it
 * starts hidden, so it never pops in while the user is scrolling down, and from then on follows the scroll like any other bar: back as the
 * page scrolls up. It is removed again when the element is back in view.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {nextTick} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import ScrollRevealBar from '@/components/common/ScrollRevealBar.vue'
import {setTestDisplay} from '../testDisplay'
import {makePageScroller, removeScroller, scrollTo} from '../scrollContainer'

// what an IntersectionObserver would report: the page's head in view, below the viewport, or scrolled out above it
let callback: (entries: any[]) => void
let observed: Element[]
let options: any
const disconnect = vi.fn()

class FakeObserver {
    constructor(cb: (entries: any[]) => void, opts?: any) {
        callback = cb
        options = opts
        observed = []
    }
    observe(element: Element) { observed.push(element) }
    disconnect = disconnect
    unobserve() {}
}

const IN_VIEW = {isIntersecting: true, boundingClientRect: {bottom: 100}, rootBounds: {top: 56}}
const BELOW = {isIntersecting: false, boundingClientRect: {bottom: 900}, rootBounds: {top: 56}}
const ABOVE = {isIntersecting: false, boundingClientRect: {bottom: 20}, rootBounds: {top: 56}}

function mountBar(target: HTMLElement | null) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})
    return mount(ScrollRevealBar, {
        props: {target},
        slots: {default: '<span class="content">Actions</span>'},
        attachTo: document.body,
        global: {plugins: [i18n]},
    })
}

beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    disconnect.mockClear()
    setTestDisplay({mobileBreakpoint: 9999})
    makePageScroller()
})

afterEach(() => {
    vi.unstubAllGlobals()
    removeScroller()
})

describe('ScrollRevealBar', () => {
    it('watches the element it is given, and is not there while the element is in view', async () => {
        const head = document.createElement('div')
        const w = mountBar(head)
        await nextTick()

        expect(observed).toEqual([head])
        callback([IN_VIEW])
        await nextTick()
        expect(w.find('.chrome-bar').exists()).toBe(false)
        w.unmount()
    })

    // (the layout sets the size of the app bar on its main area, not on the page: an element under the app bar is out of view)
    it('counts the room the app bar takes, read from the layout around the element', async () => {
        const main = document.createElement('main')
        main.setAttribute('style', '--v-layout-top: 56px; --v-layout-bottom: 56px')
        const head = document.createElement('div')
        main.appendChild(head)
        document.body.appendChild(main)
        const w = mountBar(head)
        await nextTick()

        expect(options.rootMargin).toBe('-56px 0px 0px 0px')
        w.unmount()
        main.remove()
    })

    it('is not there either while the element is still below the viewport: it has not been scrolled past', async () => {
        const w = mountBar(document.createElement('div'))
        await nextTick()

        callback([BELOW])
        await nextTick()

        expect(w.find('.chrome-bar').exists()).toBe(false)
        w.unmount()
    })

    it('is added once the element has scrolled out above, and starts hidden', async () => {
        const w = mountBar(document.createElement('div'))
        await nextTick()

        callback([ABOVE])
        await flushPromises()

        expect(w.get('.chrome-bar--top .content').text()).toBe('Actions')
        expect(w.get('.chrome-bar').classes()).toContain('chrome-bar--collapsed')
        expect(w.find('.scroll-reveal-slot .chrome-bar').exists()).toBe(true)
        w.unmount()
    })

    // a bar added in the page's flow would push the content down by its height at the moment the user is scrolling: it takes no room of its own.
    // jsdom does no layout, so the rule of the slot is what can be checked here
    it('has a style rule that gives its slot no height and keeps it under the app bar', () => {
        const source = readFileSync(resolve(__dirname, '../../components/common/ScrollRevealBar.vue'), 'utf8')
        const rule = source.match(/\.scroll-reveal-slot \{([^}]*)\}/)?.[1]

        expect(rule).toContain('height: 0;')
        expect(rule).toContain('position: sticky;')
        expect(rule).toContain('top: var(--v-layout-top, 0px);')
    })

    it('comes back as the page scrolls up', async () => {
        const w = mountBar(document.createElement('div'))
        await nextTick()
        callback([ABOVE])
        await flushPromises()

        await scrollTo(300)
        expect(w.get('.chrome-bar').classes()).toContain('chrome-bar--collapsed')
        await scrollTo(250)
        await scrollTo(200)

        expect(w.get('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
        w.unmount()
    })

    it('is removed again when the element is back in view', async () => {
        const w = mountBar(document.createElement('div'))
        await nextTick()
        callback([ABOVE])
        await nextTick()
        expect(w.find('.chrome-bar').exists()).toBe(true)

        callback([IN_VIEW])
        await nextTick()

        expect(w.find('.chrome-bar').exists()).toBe(false)
        w.unmount()
    })

    it('stops watching when it is unmounted', async () => {
        const w = mountBar(document.createElement('div'))
        await nextTick()

        w.unmount()

        expect(disconnect).toHaveBeenCalled()
    })

    it('watches nothing and is not there while it is given no element', async () => {
        callback = undefined as any
        const w = mountBar(null)
        await nextTick()

        expect(callback).toBeUndefined()
        expect(w.find('.chrome-bar').exists()).toBe(false)
        w.unmount()
    })

    it('is not there where the browser has no IntersectionObserver', async () => {
        vi.stubGlobal('IntersectionObserver', undefined)
        const w = mountBar(document.createElement('div'))
        await flushPromises()

        expect(w.find('.chrome-bar').exists()).toBe(false)
        w.unmount()
    })

    it('leaves the old element and watches the new one when it is given another', async () => {
        const first = document.createElement('div')
        const second = document.createElement('div')
        const w = mountBar(first)
        await nextTick()
        callback([ABOVE])
        await flushPromises()
        disconnect.mockClear()

        await w.setProps({target: second})
        await flushPromises()

        expect(disconnect).toHaveBeenCalledTimes(1)
        expect(observed).toEqual([second])
        expect(w.find('.chrome-bar').exists()).toBe(false)
        w.unmount()
    })

    it.each([[40, true], [70, false]])('measures against the app bar when the observer gives no bounds: a bottom of %ipx', async (bottom, shown) => {
        const main = document.createElement('main')
        main.setAttribute('style', '--v-layout-top: 56px')
        const head = document.createElement('div')
        main.appendChild(head)
        document.body.appendChild(main)
        const w = mountBar(head)
        await nextTick()

        callback([{isIntersecting: false, boundingClientRect: {bottom}, rootBounds: null}])
        await flushPromises()

        expect(w.find('.chrome-bar').exists()).toBe(shown)
        w.unmount()
        main.remove()
    })

    it('paints the bar in the tone it is given', async () => {
        const w = mountBar(document.createElement('div'))
        await w.setProps({tone: 'background'})
        await nextTick()
        callback([ABOVE])
        await flushPromises()

        expect(w.get('.chrome-bar').classes()).toContain('chrome-bar--on-background')
        w.unmount()
    })
})
