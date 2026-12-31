/**
 * ScrollChromeBar wraps the header or footer of a dialog: it pins the bar to its edge of the scrolling dialog; on mobile the bar collapses to
 * one small button while the content scrolls away from it, on desktop it stays put and only gains a divider.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h, nextTick, ref} from 'vue'
import {mount} from '@vue/test-utils'
import {ignorePageScrolls, pageTopBars, SCROLL_CHROME_SCROLLER_KEY} from '@/composables/useScrollChrome'
import {createI18n} from 'vue-i18n'
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'
import {setTestDisplay} from '../testDisplay'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {mockReducedMotion} from '../reducedMotion'
import {CONTENT, makePageScroller, makeScroller, removeScroller, scrollerHost, scrollTo} from '../scrollContainer'

const MOBILE = {mobileBreakpoint: 9999}
const DESKTOP = {mobileBreakpoint: 0}

function mountBar(props: Record<string, unknown> = {}) {
    return mount(ScrollChromeBar, {
        props: {edge: 'top', ...props},
        slots: {default: '<span class="content">Title</span><button class="inner-button">Close</button>'},
        attachTo: scrollerHost(),
        global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})]},
    })
}

beforeEach(() => {
    makeScroller()
})

afterEach(removeScroller)

describe('ScrollChromeBar', () => {
    it('renders only its content, with no bar, when it is not active', () => {
        const w = mountBar({active: false})
        expect(w.find('.chrome-bar').exists()).toBe(false)
        expect(w.find('.content').exists()).toBe(true)
    })

    // a bar over a card is the colour of the card; a bar over the page (a list's paging) is the colour of the page
    it('is painted as a surface by default, and as the page when asked', () => {
        expect(mountBar().get('.chrome-bar').classes()).not.toContain('chrome-bar--on-background')
        expect(mountBar({tone: 'background'}).get('.chrome-bar').classes()).toContain('chrome-bar--on-background')
    })

    it('is marked while it is at its own edge, where it appears without sliding', async () => {
        const header = mountBar({edge: 'top'})
        expect(header.get('.chrome-bar').classes()).toContain('chrome-bar--at-edge')

        await scrollTo(200)
        expect(header.get('.chrome-bar').classes()).not.toContain('chrome-bar--at-edge')
    })

    // a bar is either there or away, never part way
    describe('moving with the scroll', () => {
        const barHeight = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
        beforeEach(() => {
            setTestDisplay(MOBILE)
            barHeight.mockReturnValue(100)
        })
        afterEach(() => barHeight.mockReset())

        it('moves a header up and a footer down by its whole height at once', async () => {
            const header = mountBar({edge: 'top'})
            const footer = mountBar({edge: 'bottom'})
            await scrollTo(30)
            expect(header.get('.chrome-bar__inner').attributes('style')).toContain('translateY(-100px)')
            expect(footer.get('.chrome-bar__inner').attributes('style')).toContain('translateY(100px)')
            expect(header.get('.chrome-bar').classes()).toContain('chrome-bar--collapsed')
        })

        // a page's head is switched on after it mounted, when its description is closed
        it('moves by its whole height when it became a bar after it was mounted', async () => {
            const header = mountBar({edge: 'top', active: false})
            await header.setProps({active: true})
            await nextTick()
            await scrollTo(30)
            expect(header.get('.chrome-bar__inner').attributes('style')).toContain('translateY(-100px)')
        })
    })

    // a bar with nothing in it (only Back) is not reason enough to hide anything, but goes along when another bar is
    describe('a bar that does not count', () => {
        beforeEach(() => setTestDisplay(MOBILE))

        it('stays in the flow of the content when no bar on the screen counts', async () => {
            const w = mountBar({counts: false})
            await scrollTo(200)
            expect(w.get('.chrome-bar').classes()).toContain('chrome-bar--static')
            expect(w.get('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
        })

        it('is pinned and goes away with a bar that does', async () => {
            const header = mountBar({counts: false})
            mountBar({edge: 'bottom'})
            await scrollTo(200)
            expect(header.get('.chrome-bar').classes()).not.toContain('chrome-bar--static')
            expect(header.get('.chrome-bar').classes()).toContain('chrome-bar--collapsed')
        })

        it('stays in the flow on desktop, where nothing hides', () => {
            setTestDisplay(DESKTOP)
            const header = mountBar({counts: false})
            mountBar({edge: 'bottom'})
            expect(header.get('.chrome-bar').classes()).toContain('chrome-bar--static')
        })
    })

    it('wraps its content in a bar on the edge it is given', () => {
        expect(mountBar({edge: 'top'}).find('.chrome-bar--top .content').exists()).toBe(true)
        expect(mountBar({edge: 'bottom'}).find('.chrome-bar--bottom .content').exists()).toBe(true)
    })

    describe('with a scroller a container provides', () => {
        function mountWithProvided(element: HTMLElement, host: HTMLElement) {
            return mount(ScrollChromeBar, {
                props: {edge: 'top'},
                slots: {default: '<span class="content">Title</span>'},
                attachTo: host,
                global: {
                    plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})],
                    provide: {[SCROLL_CHROME_SCROLLER_KEY as symbol]: ref(element)},
                },
            })
        }

        beforeEach(() => setTestDisplay(MOBILE))

        it('follows it, even when no ancestor looks like a scroller', async () => {
            const element = makeScroller(CONTENT, 'visible')
            const w = mountWithProvided(element, scrollerHost())
            await scrollTo(200)
            expect(w.find('.chrome-bar').classes()).toContain('chrome-bar--collapsed')
        })

        it('ignores it when the bar is not inside it, as in a dialog nested in the body of another', async () => {
            const element = makeScroller()
            const elsewhere = document.createElement('div')
            document.body.appendChild(elsewhere)
            const w = mountWithProvided(element, elsewhere)
            await scrollTo(200)
            expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
        })
    })

    describe('when the user prefers reduced motion', () => {
        let motion: ReturnType<typeof mockReducedMotion>

        beforeEach(() => setTestDisplay(MOBILE))

        afterEach(() => motion.restore())

        it('stays pinned on mobile: nothing collapses and there is no small button', async () => {
            motion = mockReducedMotion(true)
            const w = mountBar()
            await scrollTo(200)
            expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
            expect(w.find('.chrome-bar__compact').exists()).toBe(false)
        })

        it('still collapses on mobile when the user has no such preference', async () => {
            motion = mockReducedMotion(false)
            const w = mountBar()
            await scrollTo(200)
            expect(w.find('.chrome-bar').classes()).toContain('chrome-bar--collapsed')
        })

        it('brings a collapsed bar back, pinned, when the preference is turned on while it is open', async () => {
            motion = mockReducedMotion(false)
            const w = mountBar()
            await scrollTo(200)
            expect(w.find('.chrome-bar').classes()).toContain('chrome-bar--collapsed')
            motion.set(true)
            await nextTick()
            expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
            expect(w.find('.chrome-bar__compact').exists()).toBe(false)
        })
    })

    describe('on mobile', () => {
        beforeEach(() => setTestDisplay(MOBILE))

        it('starts full, without the small button showing', () => {
            const w = mountBar()
            expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
            expect(w.get('.chrome-bar__inner').attributes('style')).toBeUndefined()
            expect(w.get('.chrome-bar__compact').classes()).not.toContain('scroll-peek--shown')
        })

        it('collapses while the content scrolls down and brings the bar back on scrolling up', async () => {
            const w = mountBar()
            await scrollTo(200)
            expect(w.find('.chrome-bar').classes()).toContain('chrome-bar--collapsed')
            await scrollTo(150)
            await scrollTo(100)
            expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
        })

        it('has a small button that opens the bar again, with a label for screen readers', async () => {
            const w = mountBar()
            await scrollTo(200)
            const button = w.get('.chrome-bar__compact')
            expect(button.attributes('aria-label')).toBeTruthy()
            await button.trigger('click')
            expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
        })

        it('keeps the small button out of the tab order until the bar is collapsed, and says it opens something', async () => {
            const w = mountBar()
            expect(w.get('.chrome-bar__compact').attributes('tabindex')).toBe('-1')
            await scrollTo(200)
            const button = w.get('.chrome-bar__compact')
            expect(button.attributes('tabindex')).toBe('0')
            expect(button.attributes('aria-expanded')).toBe('false')
        })

        it('moves focus into the bar it opens, so the small button does not keep focus while invisible', async () => {
            const w = mountBar()
            await scrollTo(200)
            const button = w.get('.chrome-bar__compact')
            ;(button.element as HTMLElement).focus()
            await button.trigger('click')
            expect(document.activeElement).toBe(w.get('.inner-button').element)
        })

        // a header with a search box: opening it again should leave the cursor where the user types, not on the close button before it
        it('puts the focus in the field when the bar has one, as a search box in a header', async () => {
            const w = mount(ScrollChromeBar, {
                props: {edge: 'top'},
                slots: {default: '<button class="close-button">Close</button><input class="search-field" />'},
                attachTo: scrollerHost(),
                global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})]},
            })
            await scrollTo(200)

            await w.get('.chrome-bar__compact').trigger('click')

            expect(document.activeElement).toBe(w.get('.search-field').element)
        })

        it('is full at its own edge: a footer at the very bottom does not collapse', async () => {
            const w = mountBar({edge: 'bottom'})
            await scrollTo(200)
            expect(w.find('.chrome-bar').classes()).toContain('chrome-bar--collapsed')
            await scrollTo(500)
            expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
        })
    })

    // two buttons that do the same thing are one too many: with a footer on the screen it is the one way back, and brings every bar with it
    describe('on mobile with a header and a footer', () => {
        beforeEach(() => setTestDisplay(MOBILE))

        function mountBoth(edges: Array<'top' | 'bottom'>) {
            const Both = defineComponent({render: () => h('div', edges.map(edge => h(ScrollChromeBar, {edge}, () => h('span', edge))))})
            return mount(Both, {
                attachTo: scrollerHost(),
                global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})]},
            })
        }
        const shownButtons = (w: ReturnType<typeof mountBoth>) => w.findAll('.chrome-bar__compact.scroll-peek--shown')
        const bar = (w: ReturnType<typeof mountBoth>, edge: string) => w.get(`.chrome-bar--${edge}`)

        it('leaves one button, at the bottom, when the bars have stepped aside', async () => {
            const w = mountBoth(['top', 'bottom'])
            await scrollTo(200)

            expect(bar(w, 'top').classes()).toContain('chrome-bar--collapsed')
            expect(shownButtons(w)).toHaveLength(1)
            expect(bar(w, 'bottom').find('.chrome-bar__compact.scroll-peek--shown').exists()).toBe(true)
        })

        it('brings both bars back with that button', async () => {
            const w = mountBoth(['top', 'bottom'])
            await scrollTo(200)

            await bar(w, 'bottom').get('.chrome-bar__compact').trigger('click')

            expect(bar(w, 'top').classes()).not.toContain('chrome-bar--collapsed')
            expect(bar(w, 'bottom').classes()).not.toContain('chrome-bar--collapsed')
        })

        it('keeps the header\'s own button when there is no footer to bring it back', async () => {
            const w = mountBoth(['top'])
            await scrollTo(200)

            expect(shownButtons(w)).toHaveLength(1)
            expect(bar(w, 'top').find('.chrome-bar__compact.scroll-peek--shown').exists()).toBe(true)
        })
    })

    describe('on desktop', () => {
        beforeEach(() => setTestDisplay(DESKTOP))

        it('stays pinned and has no small button, however the content scrolls', async () => {
            const w = mountBar()
            await scrollTo(200)
            expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
            expect(w.find('.chrome-bar__compact').exists()).toBe(false)
        })

        it('draws a divider only once the content has scrolled away from the bar', async () => {
            const w = mountBar()
            expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--divider')
            await scrollTo(200)
            expect(w.find('.chrome-bar').classes()).toContain('chrome-bar--divider')
        })
    })
})

describe('a page that scrolls itself', () => {
    beforeEach(() => setTestDisplay({mobileBreakpoint: 9999}))
    afterEach(() => removeScroller())

    // a list scrolling today into place is not the user: neither its own bar nor the app's navigation may step aside for it
    it('is followed by no bar of the page', async () => {
        makePageScroller()
        const w = mountBar({edge: 'bottom'})
        await nextTick()

        ignorePageScrolls()
        await scrollTo(300)

        expect(w.get('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
        w.unmount()
    })
})

describe('a bar that yields to another', () => {
    beforeEach(() => {
        setTestDisplay({mobileBreakpoint: 9999})
        makePageScroller()
    })

    it('is not counted among the bars at the top of the page, and counts again once it stops yielding', async () => {
        const before = pageTopBars.value
        const w = mountBar({yields: true})
        await nextTick()
        expect(pageTopBars.value).toBe(before)

        await w.setProps({yields: false})
        expect(pageTopBars.value).toBe(before + 1)

        w.unmount()
        expect(pageTopBars.value).toBe(before)
    })
})

// jsdom does not apply :has(:focus-visible), so the rule itself is what can be checked here
describe('a bar with keyboard focus inside', () => {
    it('has a style rule that shows it in full and lets it be used', () => {
        const source = readFileSync(resolve(__dirname, '../../components/common/ScrollChromeBar.vue'), 'utf8')
        const rule = source.match(/\.chrome-bar \.chrome-bar__inner:has\(:focus-visible\) \{([^}]*)\}/)?.[1]

        expect(rule).toContain('transform: none !important;')
        expect(rule).toContain('visibility: visible;')
        expect(rule).toContain('pointer-events: auto;')
    })
})
