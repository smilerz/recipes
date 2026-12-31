/**
 * useScrollChrome lets the header and footer of something that scrolls (a dialog's card, or the page) step aside. There is ONE switch per
 * scrolling element: every bar on it is away or shown together, never part way. The first scroll down sends them away; a change of direction,
 * up or down, brings them back for that swipe; the next swipe the same way sends them away again. At either end of the content they are shown.
 * They only step aside at all where there is more than 200px to scroll and some bar has something in it (a bar that only holds Back, and
 * the app's navigation, follow the others but do not count), unless the screen says otherwise.
 *
 * jsdom has no layout, so the scroll container gets the sizes and scroll position a browser would report.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h, MaybeRefOrGetter, nextTick, ref} from 'vue'
import {mount, VueWrapper} from '@vue/test-utils'
import {ignorePageScrolls, pagePeek, resetScrollInput, showPageBars, SWIPE_END_DELAY, useScrollChrome} from '@/composables/useScrollChrome'
import {CONTENT, FITS, makePageScroller, makeScroller, removeScroller, scrollerHost, scrollTo} from '../scrollContainer'

/** the bar is 100px high: that is how far it has to move to be out of sight */
const TRAVEL = 100

/** the scrolling stops: the swipe is over */
function stopScrolling() {
    vi.advanceTimersByTime(SWIPE_END_DELAY + 20)
}

/** a bar mounted somewhere inside the scroller, `levels` plain wrappers below it; the composable's state is handed back directly */
function mountChrome(edge: 'top' | 'bottom', collapsible: MaybeRefOrGetter<boolean> = true, levels = 0, travel: MaybeRefOrGetter<number> | undefined = TRAVEL,
                     options: Parameters<typeof useScrollChrome>[5] = {}) {
    const host = scrollerHost(levels)

    let chrome!: ReturnType<typeof useScrollChrome>
    const Bar = defineComponent({
        setup() {
            const root = ref<HTMLElement | null>(null)
            chrome = useScrollChrome(root, edge, collapsible, undefined, travel, options)
            return () => h('div', {ref: root})
        },
    })
    const wrapper: VueWrapper = mount(Bar, {attachTo: host})
    return {wrapper, chrome}
}

beforeEach(() => {
    resetScrollInput()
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

    it('sends the whole bar away on the first scroll down, never part of it', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(20)
        expect(chrome.hidden.value).toBe(TRAVEL)
        expect(chrome.collapsed.value).toBe(true)
        stopScrolling()
        expect(chrome.hidden.value).toBe(TRAVEL)
    })

    it('does not send the bar away for a wobble of a few pixels', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(5)
        expect(chrome.collapsed.value).toBe(false)
    })

    describe('one switch for everything on the screen', () => {
        it('moves the header and the footer together', async () => {
            makeScroller()
            const header = mountChrome('top')
            const footer = mountChrome('bottom')
            await scrollTo(100)
            expect([header.chrome.collapsed.value, footer.chrome.collapsed.value]).toEqual([true, true])
            await scrollTo(80)
            await scrollTo(60)
            expect([header.chrome.collapsed.value, footer.chrome.collapsed.value]).toEqual([false, false])
        })

        it.each(['top', 'bottom'] as const)('brings both back when the %s one is opened from its button', async edge => {
            makeScroller()
            const bars = {top: mountChrome('top'), bottom: mountChrome('bottom')}
            await scrollTo(100)
            bars[edge].chrome.expand()
            expect([bars.top.chrome.collapsed.value, bars.bottom.chrome.collapsed.value]).toEqual([false, false])
        })

        it.each([['top of the content', 0], ['bottom of the content', 500]])('shows both at the %s', async (_name, end) => {
            makeScroller()
            const header = mountChrome('top')
            const footer = mountChrome('bottom')
            await scrollTo(200)
            await scrollTo(end as number)
            expect([header.chrome.collapsed.value, footer.chrome.collapsed.value]).toEqual([false, false])
        })

        it('moves a bar with nothing in it (only Back, the navigation) along with one that has', async () => {
            makeScroller()
            const header = mountChrome('top', true, 0, TRAVEL, {counts: false})
            mountChrome('bottom')
            await scrollTo(100)
            expect(header.chrome.collapsed.value).toBe(true)
        })
    })

    describe('a swipe', () => {
        it.each([['down', 400, 200, 230, 330], ['up', 200, 400, 370, 270]])('after a turn %s: the bars are back for it, and the next one the same way takes them away',
            async (_way, from, to, turn, next) => {
                makeScroller()
                const {chrome} = mountChrome('top')
                await scrollTo(from as number)
                stopScrolling()
                await scrollTo(((from as number) + (to as number)) / 2)
                await scrollTo(to as number)
                stopScrolling()
                // a turn is two moves the new way
                await scrollTo(((to as number) + (turn as number)) / 2)
                await scrollTo(turn as number)
                // the swipe that turned keeps them, however far it goes on
                expect(chrome.collapsed.value).toBe(false)
                await scrollTo(((turn as number) + (next as number)) / 2)
                expect(chrome.collapsed.value).toBe(false)
                stopScrolling()
                await scrollTo(next as number)
                expect(chrome.collapsed.value).toBe(true)
            })

        it('leaves the bars away while the scrolling goes on the same way', async () => {
            makeScroller()
            const {chrome} = mountChrome('top')
            await scrollTo(100)
            stopScrolling()
            await scrollTo(200)
            expect(chrome.collapsed.value).toBe(true)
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
            expect(chrome.collapsed.value).toBe(false)
        })

        // a turn of the finger is read from more than one scroll event: one stray event the other way is a slip, not a decision
        describe('turning round takes more than one move', () => {
            /** hidden, scrolled down to 400, the swipe over */
            async function hiddenAt400() {
                makeScroller()
                const {chrome} = mountChrome('top')
                await scrollTo(300)
                await scrollTo(400)
                stopScrolling()
                expect(chrome.collapsed.value).toBe(true)
                return chrome
            }
            const wheel = (deltaY: number) => window.dispatchEvent(new WheelEvent('wheel', {deltaY}))
            const key = (name: string) => window.dispatchEvent(new KeyboardEvent('keydown', {key: name}))

            it('a finger: one event back is a slip, a second one the same way is a turn', async () => {
                const chrome = await hiddenAt400()
                window.dispatchEvent(new Event('touchstart'))
                await scrollTo(380)
                expect(chrome.collapsed.value).toBe(true)
                await scrollTo(360)
                expect(chrome.collapsed.value).toBe(false)
            })

            it('a mouse wheel: it takes three notches up, not two', async () => {
                const chrome = await hiddenAt400()
                wheel(-100)
                await scrollTo(380)
                wheel(-100)
                await scrollTo(360)
                expect(chrome.collapsed.value).toBe(true)
                wheel(-100)
                await scrollTo(340)
                expect(chrome.collapsed.value).toBe(false)
            })

            it('the arrow keys count the same as the wheel', async () => {
                const chrome = await hiddenAt400()
                for (const y of [380, 360]) {
                    key('ArrowUp')
                    await scrollTo(y)
                }
                expect(chrome.collapsed.value).toBe(true)
                key('ArrowUp')
                await scrollTo(340)
                expect(chrome.collapsed.value).toBe(false)
            })

            it('a notch the other way starts the count again', async () => {
                const chrome = await hiddenAt400()
                wheel(-100)
                await scrollTo(380)
                wheel(-100)
                await scrollTo(360)
                wheel(100)
                await scrollTo(380)
                wheel(-100)
                await scrollTo(360)
                expect(chrome.collapsed.value).toBe(true)
            })
        })

        it('does not treat an event without any movement as scrolling', async () => {
            makeScroller()
            const {chrome} = mountChrome('top')
            await scrollTo(60)
            chrome.expand()
            await scrollTo(60)
            expect(chrome.collapsed.value).toBe(false)
        })
    })

    describe('whether the bars step aside at all', () => {
        it('keeps them when nothing on the screen has anything in it', async () => {
            makeScroller()
            const {chrome} = mountChrome('top', true, 0, TRAVEL, {counts: false})
            await scrollTo(200)
            expect(chrome.collapsed.value).toBe(false)
        })

        it('follows a bar whose content arrives or leaves', async () => {
            makeScroller()
            const counts = ref(false)
            const {chrome} = mountChrome('top', true, 0, TRAVEL, {counts})
            await scrollTo(200)
            expect(chrome.collapsed.value).toBe(false)
            counts.value = true
            await scrollTo(300)
            expect(chrome.collapsed.value).toBe(true)
            counts.value = false
            expect(chrome.collapsed.value).toBe(false)
        })

        it('can be switched on for a screen with nothing in its bars', async () => {
            makeScroller()
            const {chrome} = mountChrome('top', true, 0, TRAVEL, {counts: false, peek: true})
            await scrollTo(200)
            expect(chrome.collapsed.value).toBe(true)
        })

        it('can be switched off for a screen', async () => {
            makeScroller()
            const {chrome} = mountChrome('top', true, 0, TRAVEL, {peek: false})
            await scrollTo(200)
            expect(chrome.collapsed.value).toBe(false)
        })

        it('takes that from the page for the bars of a page', async () => {
            makePageScroller()
            const host = document.createElement('div')
            document.body.appendChild(host)
            let chrome!: ReturnType<typeof useScrollChrome>
            const wrapper = mount(defineComponent({
                setup() {
                    const root = ref<HTMLElement | null>(null)
                    chrome = useScrollChrome(root, 'top', true, undefined, TRAVEL)
                    return () => h('span', {ref: root})
                },
            }), {attachTo: host})

            pagePeek.value = false
            await scrollTo(200)
            expect(chrome.collapsed.value).toBe(false)

            pagePeek.value = undefined
            await scrollTo(300)
            expect(chrome.collapsed.value).toBe(true)

            wrapper.unmount()
            host.remove()
        })
    })

    // a page that scrolls itself (a list that scrolls today into place) is not the user scrolling down: it says so, and the bars follow only what comes after
    it('ignores the scroll it is told about, and follows the user from where that left the content', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')

        chrome.ignoreNextScroll()
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(false)

        stopScrolling()
        await scrollTo(260)
        expect(chrome.collapsed.value).toBe(true)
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
            stopScrolling()
            await scrollTo(285)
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

    it('expand() brings a hidden bar back, and scrolling on the same way takes it away again', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(true)
        chrome.expand()
        expect(chrome.hidden.value).toBe(0)
        stopScrolling()
        await scrollTo(230)
        expect(chrome.collapsed.value).toBe(true)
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

    // hidden stays 0 after unmount whatever the listener does, so what the listener would read is watched instead
    it('no longer measures the scroller once its last bar is unmounted', async () => {
        const element = makeScroller()
        const {wrapper} = mountChrome('top')
        const read = vi.fn(() => 1000)
        Object.defineProperty(element, 'scrollHeight', {configurable: true, get: read})
        await scrollTo(100)
        expect(read).toHaveBeenCalled()

        wrapper.unmount()
        read.mockClear()
        await scrollTo(200)
        expect(read).not.toHaveBeenCalled()
    })
})

// what the app and the meal plan agenda call for the page as a whole
describe('showPageBars and ignorePageScrolls', () => {
    const mounted: VueWrapper[] = []
    const hosts: HTMLElement[] = []
    afterEach(() => {
        mounted.splice(0).forEach(wrapper => wrapper.unmount())
        hosts.splice(0).forEach(host => host.remove())
    })

    function mountPageBar() {
        makePageScroller()
        const host = document.createElement('div')
        document.body.appendChild(host)
        hosts.push(host)
        let chrome!: ReturnType<typeof useScrollChrome>
        mounted.push(mount(defineComponent({
            setup() {
                const root = ref<HTMLElement | null>(null)
                chrome = useScrollChrome(root, 'top', true, undefined, TRAVEL)
                return () => h('span', {ref: root})
            },
        }), {attachTo: host}))
        return chrome
    }

    it('brings the bars of the page back', async () => {
        const chrome = mountPageBar()
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(true)

        showPageBars()

        expect(chrome.collapsed.value).toBe(false)
    })

    it('has the bars of the page stay for a scroll the page makes itself', async () => {
        const chrome = mountPageBar()

        ignorePageScrolls()
        await scrollTo(200)

        expect(chrome.collapsed.value).toBe(false)
    })

    it('leaves the bars of a dialog alone', async () => {
        makeScroller()
        const {chrome, wrapper} = mountChrome('top')
        mounted.push(wrapper)

        ignorePageScrolls()
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(true)

        showPageBars()
        expect(chrome.collapsed.value).toBe(true)
    })
})

describe('notches of the wheel', () => {
    const wheel = (deltaY: number) => window.dispatchEvent(new WheelEvent('wheel', {deltaY}))

    // three notches make a turn only when they follow each other: after a pause the count starts again
    it('are counted afresh after a pause of 600ms', async () => {
        makeScroller()
        const {chrome, wrapper} = mountChrome('top')
        await scrollTo(400)
        stopScrolling()
        wheel(-100)
        await scrollTo(380)
        wheel(-100)
        await scrollTo(360)

        vi.advanceTimersByTime(600)
        wheel(-100)
        await scrollTo(340)

        expect(chrome.collapsed.value).toBe(true)
        wrapper.unmount()
    })
})
