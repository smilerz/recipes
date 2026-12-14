/**
 * useScrollChrome lets the header or footer of something that scrolls (a dialog's card, or the page) step aside, scroll-linked: the bar's
 * hidden offset follows the first scroll down one to one, clamped to the bar's own height. Turning back up shows the whole bar at once,
 * turning down again hides all of it; at its own edge it is fully shown at once; when the scrolling stops a
 * half-hidden bar settles to the nearer state.
 *
 * jsdom has no layout, so the scroll container gets the sizes and scroll position a browser would report.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h, MaybeRefOrGetter, nextTick, ref} from 'vue'
import {mount, VueWrapper} from '@vue/test-utils'
import {SETTLE_DELAY, useScrollChrome} from '@/composables/useScrollChrome'
import {CONTENT, FITS, makePageScroller, makeScroller, removeScroller, scrollerHost, scrollTo} from '../scrollContainer'

/** the bar is 100px high: that much scrolling hides it, and that much scrolling back shows it */
const TRAVEL = 100

/** scrolling stops: a half-hidden bar settles */
function stopScrolling() {
    vi.advanceTimersByTime(SETTLE_DELAY + 20)
}

/** a bar mounted somewhere inside the scroller, `levels` plain wrappers below it; the composable's state is handed back directly */
function mountChrome(edge: 'top' | 'bottom', collapsible: MaybeRefOrGetter<boolean> = true, levels = 0, travel: MaybeRefOrGetter<number> | undefined = TRAVEL) {
    const host = scrollerHost(levels)

    let chrome!: ReturnType<typeof useScrollChrome>
    const Bar = defineComponent({
        setup() {
            const root = ref<HTMLElement | null>(null)
            chrome = useScrollChrome(root, edge, collapsible, undefined, travel)
            return () => h('div', {ref: root})
        },
    })
    const wrapper: VueWrapper = mount(Bar, {attachTo: host})
    return {wrapper, chrome}
}

beforeEach(() => {
    // only the timers the composable uses: newer jsdom schedules its own work with setImmediate, which would be counted otherwise
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']})
})

afterEach(() => {
    removeScroller()
    vi.useRealTimers()
})

describe('useScrollChrome', () => {
    it('never hides when the content fits', async () => {
        makeScroller(FITS)
        const {chrome} = mountChrome('top')
        await scrollTo(200)
        expect(chrome.hidden.value).toBe(0)
        expect(chrome.collapsed.value).toBe(false)
        expect(chrome.divider.value).toBe(false)
    })

    // with little to scroll, a bar stepping aside gains almost nothing and only leaves a button in the way
    it.each(['top', 'bottom'] as const)('keeps a %s bar when there is 200px or less to scroll', async edge => {
        makeScroller({scrollHeight: 700, clientHeight: 500})
        const {chrome} = mountChrome(edge)
        await scrollTo(60)
        await scrollTo(120)
        expect(chrome.hidden.value).toBe(0)
        expect(chrome.collapsed.value).toBe(false)
        // the content still passes under the bar, so it is still divided from it
        expect(chrome.divider.value).toBe(true)
    })

    it('lets a bar step aside once there is more than that to scroll', async () => {
        makeScroller({scrollHeight: 701, clientHeight: 500})
        const {chrome} = mountChrome('top')
        await scrollTo(120)
        expect(chrome.collapsed.value).toBe(true)
    })

    it('hides by exactly the distance scrolled, in the middle of the content', async () => {
        makeScroller()
        const header = mountChrome('top')
        const footer = mountChrome('bottom')
        await scrollTo(40)
        await scrollTo(100)
        expect([header.chrome.hidden.value, footer.chrome.hidden.value]).toEqual([TRAVEL, TRAVEL])
        expect([header.chrome.collapsed.value, footer.chrome.collapsed.value]).toEqual([true, true])
    })

    it('moves with the scroll however it is delivered: the same distance hides the same amount', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(10)
        await scrollTo(25)
        await scrollTo(40)
        await scrollTo(60)
        expect(chrome.hidden.value).toBe(60)
        expect(chrome.collapsed.value).toBe(false)
    })

    it('never hides further than the bar is high', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(400)
        expect(chrome.hidden.value).toBe(TRAVEL)
    })

    // the pattern: changing direction shows the whole bar at once, changing direction again puts it back to its small button
    it('shows the bar in full, with a transition, as soon as the scrolling turns back up', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(300)
        await scrollTo(270)
        expect(chrome.hidden.value).toBe(0)
        expect(chrome.settling.value).toBe(true)

        // the same gesture going on does not cut the transition short, and nothing moves when it stops
        await scrollTo(250)
        expect(chrome.settling.value).toBe(true)
        stopScrolling()
        expect(chrome.hidden.value).toBe(0)
    })

    // a swipe is what happens between two stops: the swipe that turned keeps the bar, the next one the same way takes it away
    it('takes a revealed bar away again with the next swipe the same way', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(400)
        await scrollTo(350)
        stopScrolling()
        await scrollTo(320)
        expect(chrome.hidden.value).toBe(30)
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(true)
    })

    it('shows the bar at every change of direction, downwards too', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(400)
        await scrollTo(350)
        stopScrolling()
        await scrollTo(200)
        stopScrolling()
        await scrollTo(230)
        expect(chrome.hidden.value).toBe(0)
        stopScrolling()
        await scrollTo(330)
        expect(chrome.collapsed.value).toBe(true)
    })

    // turning back from an edge is a change of direction, as anywhere else: the bar stays for that swipe, the next one takes it
    it('keeps a footer through the swipe that turns back from the bottom, and takes it with the next', async () => {
        makeScroller()
        const {chrome} = mountChrome('bottom')
        await scrollTo(500)
        stopScrolling()
        await scrollTo(470)
        await scrollTo(430)
        expect(chrome.hidden.value).toBe(0)
        stopScrolling()
        await scrollTo(400)
        expect(chrome.hidden.value).toBe(30)
    })

    it('keeps a header through the swipe that turns back down from the top, and takes it with the next', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(300)
        stopScrolling()
        await scrollTo(0)
        stopScrolling()
        await scrollTo(40)
        await scrollTo(90)
        expect(chrome.hidden.value).toBe(0)
        stopScrolling()
        await scrollTo(120)
        expect(chrome.hidden.value).toBeGreaterThan(0)
    })

    // a finger resting on the glass wobbles by a pixel or two
    it('does not take a wobble of a few pixels for a change of direction', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(300)
        await scrollTo(298)
        await scrollTo(300)
        expect(chrome.collapsed.value).toBe(true)

        // a slow drag adds up
        await scrollTo(297)
        await scrollTo(294)
        await scrollTo(291)
        expect(chrome.hidden.value).toBe(0)
    })

    it('does not treat an event without any movement as scrolling', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(60)
        await scrollTo(60)
        expect(chrome.hidden.value).toBe(60)
    })

    describe('settling', () => {
        it('settles a bar that is less than half hidden back to shown, with a transition', async () => {
            makeScroller()
            const {chrome} = mountChrome('top')
            await scrollTo(30)
            expect(chrome.settling.value).toBe(false)
            stopScrolling()
            expect(chrome.hidden.value).toBe(0)
            expect(chrome.settling.value).toBe(true)
        })

        it('settles a bar that is more than half hidden to hidden', async () => {
            makeScroller()
            const {chrome} = mountChrome('top')
            await scrollTo(70)
            stopScrolling()
            expect(chrome.hidden.value).toBe(TRAVEL)
            expect(chrome.collapsed.value).toBe(true)
        })

        it('leaves a fully shown or fully hidden bar alone', async () => {
            makeScroller()
            const {chrome} = mountChrome('top')
            await scrollTo(300)
            stopScrolling()
            expect(chrome.settling.value).toBe(false)
            expect(chrome.hidden.value).toBe(TRAVEL)
        })

        it('follows the scroll again, without a transition, once the next scroll starts', async () => {
            makeScroller()
            const {chrome} = mountChrome('top')
            await scrollTo(30)
            stopScrolling()
            expect(chrome.settling.value).toBe(true)
            await scrollTo(60)
            expect(chrome.settling.value).toBe(false)
            expect(chrome.hidden.value).toBe(30)
        })
    })

    // a page that scrolls itself (a list that scrolls today into place) is not the user scrolling down: it says so, and the bar follows only what comes after
    it('ignores the scroll it is told about, and follows the user from where that left the content', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')

        chrome.ignoreNextScroll()
        await scrollTo(200)
        expect(chrome.hidden.value).toBe(0)

        stopScrolling()
        await scrollTo(260)
        expect(chrome.hidden.value).toBe(60)
    })

    // a bar that appears after the page's head has scrolled away must not pop in while the user is scrolling down: it starts fully hidden
    describe('starting hidden', () => {
        it('hides the bar at once, whatever height it turns out to have, and scrolling up shows it in full', async () => {
            makeScroller()
            const travel = ref(1)
            const {chrome} = mountChrome('top', true, 0, travel)

            chrome.hideNow()
            travel.value = TRAVEL // the bar is measured after it is shown
            await nextTick()
            expect(chrome.hidden.value).toBe(TRAVEL)
            expect(chrome.collapsed.value).toBe(true)

            await scrollTo(300)
            await scrollTo(270)
            expect(chrome.hidden.value).toBe(0)
        })

        it('does nothing for a bar that is not collapsible, which is always shown', () => {
            makeScroller()
            const {chrome} = mountChrome('top', false)

            chrome.hideNow()

            expect(chrome.hidden.value).toBe(0)
        })
    })

    it('says when a bar is at its own edge: a header at the top, a footer at the bottom', async () => {
        makeScroller()
        const header = mountChrome('top')
        const footer = mountChrome('bottom')
        expect([header.chrome.atEdge.value, footer.chrome.atEdge.value]).toEqual([true, false])

        await scrollTo(200)
        expect([header.chrome.atEdge.value, footer.chrome.atEdge.value]).toEqual([false, false])

        await scrollTo(500)
        expect([header.chrome.atEdge.value, footer.chrome.atEdge.value]).toEqual([false, true])
    })

    it('shows the header in full at the top edge, at once', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(300)
        expect(chrome.hidden.value).toBe(TRAVEL)
        await scrollTo(3)
        expect(chrome.hidden.value).toBe(0)
    })

    it('shows the footer in full at the very bottom, so Save is reachable, while the header stays hidden', async () => {
        makeScroller()
        const header = mountChrome('top')
        const footer = mountChrome('bottom')
        await scrollTo(200)
        await scrollTo(500)
        expect(footer.chrome.hidden.value).toBe(0)
        expect(header.chrome.hidden.value).toBe(TRAVEL)
    })

    it('shows a bar for as little as a pixel of travel when it does not know its own height (jsdom, before layout)', async () => {
        makeScroller()
        const {chrome} = mountChrome('top', true, 0, 0) // not measured yet (passing nothing would take the helper's default)
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(true)
        await scrollTo(199)
        expect(chrome.collapsed.value).toBe(false)
    })

    it('follows the nearest scrolling ancestor, however deep the bar sits', async () => {
        makeScroller()
        const {chrome} = mountChrome('top', true, 3)
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(true)
    })

    it('follows the page when the document is what scrolls: its scroll events fire on the window', async () => {
        makePageScroller()
        const host = document.createElement('div')
        document.body.appendChild(host)
        let chrome!: ReturnType<typeof useScrollChrome>
        const Bar = defineComponent({
            setup() {
                const root = ref<HTMLElement | null>(null)
                chrome = useScrollChrome(root, 'bottom', true, undefined, TRAVEL)
                return () => h('span', {ref: root})
            },
        })
        const wrapper = mount(Bar, {attachTo: host})

        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(true)

        wrapper.unmount()
        host.remove()
    })

    it('does nothing when no ancestor scrolls', async () => {
        makeScroller(CONTENT, 'visible')
        const {chrome} = mountChrome('top')
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(false)
        expect(chrome.divider.value).toBe(false)
    })

    it('only draws a divider once the content has scrolled away from the bar edge', async () => {
        makeScroller()
        const header = mountChrome('top')
        const footer = mountChrome('bottom')
        expect(header.chrome.divider.value).toBe(false)
        expect(footer.chrome.divider.value).toBe(true)
        await scrollTo(200)
        expect(header.chrome.divider.value).toBe(true)
        expect(footer.chrome.divider.value).toBe(true)
        await scrollTo(500)
        expect(footer.chrome.divider.value).toBe(false)
    })

    it('stays pinned and never hides when not collapsible, but still draws the divider', async () => {
        makeScroller()
        const {chrome} = mountChrome('top', false)
        await scrollTo(200)
        expect(chrome.hidden.value).toBe(0)
        expect(chrome.collapsed.value).toBe(false)
        expect(chrome.divider.value).toBe(true)
    })

    it('expand() brings a hidden bar back at once, with a transition, and the next scroll hides it by the usual distance', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(true)
        chrome.expand()
        expect(chrome.hidden.value).toBe(0)
        expect(chrome.settling.value).toBe(true)
        await scrollTo(230)
        expect(chrome.hidden.value).toBe(30)
    })

    describe('with an explicit scroller', () => {
        /**
         * a bar inside the scroller (`levels` wrappers down), told which element scrolls. The scroller does not look like one
         * (overflow visible), so the nearest-ancestor search alone would not find it.
         */
        function mountInside(edge: 'top' | 'bottom', scroller: MaybeRefOrGetter<HTMLElement | null>) {
            const host = scrollerHost()
            let chrome!: ReturnType<typeof useScrollChrome>
            const Bar = defineComponent({
                setup() {
                    const root = ref<HTMLElement | null>(null)
                    chrome = useScrollChrome(root, edge, true, scroller)
                    return () => h('div', {ref: root})
                },
            })
            mount(Bar, {attachTo: host})
            return chrome
        }

        it('follows the scroller it is given, even when no ancestor looks like a scroller', async () => {
            const element = makeScroller(CONTENT, 'visible')
            const chrome = mountInside('top', element)
            await scrollTo(200)
            expect(chrome.collapsed.value).toBe(true)
        })

        it('picks up a scroller that only exists after the bar mounted, as a card rendered by its container does', async () => {
            const element = makeScroller(CONTENT, 'visible')
            const given = ref<HTMLElement | null>(null)
            const chrome = mountInside('top', given)
            given.value = element
            await nextTick()
            await scrollTo(200)
            expect(chrome.collapsed.value).toBe(true)
        })

        it('ignores a scroller that does not contain the bar, e.g. the card of an outer dialog while the bar is in a nested one', async () => {
            const outer = makeScroller()
            const elsewhere = document.createElement('div')
            document.body.appendChild(elsewhere)
            let chrome!: ReturnType<typeof useScrollChrome>
            mount(defineComponent({
                setup() {
                    const root = ref<HTMLElement | null>(null)
                    chrome = useScrollChrome(root, 'top', true, outer)
                    return () => h('div', {ref: root})
                },
            }), {attachTo: elsewhere})
            await scrollTo(200)
            expect(chrome.collapsed.value).toBe(false)
        })

        it('starts afresh when the scroller goes away: a collapsed bar comes back', async () => {
            const element = makeScroller(CONTENT, 'visible')
            const given = ref<HTMLElement | null>(element)
            const chrome = mountInside('top', given)
            await scrollTo(200)
            expect(chrome.collapsed.value).toBe(true)
            given.value = null
            await nextTick()
            expect(chrome.collapsed.value).toBe(false)
        })
    })

    it('leaves no timer behind when the bar is unmounted mid-scroll', async () => {
        makeScroller()
        const {wrapper} = mountChrome('top')
        await scrollTo(30)
        wrapper.unmount()
        expect(vi.getTimerCount()).toBe(0)
    })

    it('brings a hidden bar back when it stops being collapsible, e.g. the window is resized to desktop', async () => {
        makeScroller()
        const collapsible = ref(true)
        const {chrome} = mountChrome('top', collapsible)
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(true)
        collapsible.value = false
        await nextTick()
        expect(chrome.hidden.value).toBe(0)
        expect(chrome.collapsed.value).toBe(false)
    })

    it('stops reacting once the bar is unmounted', async () => {
        makeScroller()
        const {chrome, wrapper} = mountChrome('top')
        wrapper.unmount()
        await scrollTo(200)
        expect(chrome.hidden.value).toBe(0)
    })
})
