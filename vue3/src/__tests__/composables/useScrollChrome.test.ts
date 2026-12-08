/**
 * useScrollChrome decides when a dialog's header or footer steps aside: it follows the nearest scrolling ancestor, a bar collapses
 * while the content scrolls down, comes back when the scrolling reverses (and stays for that whole gesture), is hidden again by the next
 * gesture in the same direction, and is always full at its own edge.
 *
 * A gesture is one run of scrolling (a swipe and its momentum): it ends when scrolling pauses, or when the direction changes.
 *
 * jsdom has no layout, so the scroll container gets the sizes and scroll position a browser would report.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h, MaybeRefOrGetter, nextTick, ref} from 'vue'
import {mount, VueWrapper} from '@vue/test-utils'
import {GESTURE_GAP, useScrollChrome} from '@/composables/useScrollChrome'
import {CONTENT, FITS, makePageScroller, makeScroller, removeScroller, scrollerHost, scrollTo} from '../scrollContainer'

/** scrolling pauses: the gesture so far is over, the next scroll is a new one */
function endGesture() {
    vi.advanceTimersByTime(GESTURE_GAP + 50)
}

/** a bar mounted somewhere inside the scroller, `levels` plain wrappers below it; the composable's state is handed back directly */
function mountChrome(edge: 'top' | 'bottom', collapsible: MaybeRefOrGetter<boolean> = true, levels = 0) {
    const host = scrollerHost(levels)

    let chrome!: ReturnType<typeof useScrollChrome>
    const Bar = defineComponent({
        setup() {
            const root = ref<HTMLElement | null>(null)
            chrome = useScrollChrome(root, edge, collapsible)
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
    it('never collapses when the content fits', async () => {
        makeScroller(FITS)
        const {chrome} = mountChrome('top')
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(false)
        expect(chrome.divider.value).toBe(false)
    })

    it('collapses the header and the footer while scrolling down, in the middle of the content', async () => {
        makeScroller()
        const header = mountChrome('top')
        const footer = mountChrome('bottom')
        await scrollTo(200)
        expect(header.chrome.collapsed.value).toBe(true)
        expect(footer.chrome.collapsed.value).toBe(true)
    })

    // at its own edge a bar is already where the content leaves room for it, so it appears there at once instead of sliding in again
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

    it('keeps the header full while the scroll is still at the top edge', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(3)
        expect(chrome.collapsed.value).toBe(false)
    })

    it('shows the footer in full at the very bottom, so Save is reachable, while the header stays collapsed', async () => {
        makeScroller()
        const header = mountChrome('top')
        const footer = mountChrome('bottom')
        await scrollTo(200)
        await scrollTo(500)
        expect(footer.chrome.collapsed.value).toBe(false)
        expect(header.chrome.collapsed.value).toBe(true)
    })

    it('does not treat an event without any movement as scrolling up', async () => {
        makeScroller()
        const header = mountChrome('top')
        await scrollTo(200)
        await scrollTo(500)
        await scrollTo(500)
        expect(header.chrome.collapsed.value).toBe(true)
    })

    it('brings both bars back on scrolling up', async () => {
        makeScroller()
        const header = mountChrome('top')
        const footer = mountChrome('bottom')
        await scrollTo(300)
        await scrollTo(200)
        expect(header.chrome.collapsed.value).toBe(false)
        expect(footer.chrome.collapsed.value).toBe(false)
    })

    it('ignores a small jitter in the middle of the content', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(200)
        await scrollTo(198)
        expect(chrome.collapsed.value).toBe(true)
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
                chrome = useScrollChrome(root, 'bottom', true)
                return () => h('div', {ref: root})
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

    it('stays pinned and never collapses when not collapsible, but still draws the divider', async () => {
        makeScroller()
        const {chrome} = mountChrome('top', false)
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(false)
        expect(chrome.divider.value).toBe(true)
    })

    it('expand() opens a collapsed bar, which survives the next gesture and is hidden by the one after', async () => {
        makeScroller()
        const {chrome} = mountChrome('top')
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(true)
        chrome.expand()
        expect(chrome.collapsed.value).toBe(false)
        endGesture()
        await scrollTo(260)
        expect(chrome.collapsed.value).toBe(false)
        endGesture()
        await scrollTo(320)
        expect(chrome.collapsed.value).toBe(true)
    })

    describe('gestures', () => {
        it('keeps the bars shown through a whole long flick up after a scroll down, however far it goes', async () => {
            makeScroller()
            const header = mountChrome('top')
            const footer = mountChrome('bottom')
            await scrollTo(400)
            endGesture()
            for (const y of [380, 340, 290, 230, 170, 120, 70]) {
                await scrollTo(y)
                expect(header.chrome.collapsed.value).toBe(false)
                expect(footer.chrome.collapsed.value).toBe(false)
            }
        })

        it('hides the bars again when a new gesture continues in the same direction as the one that showed them', async () => {
            makeScroller()
            const {chrome} = mountChrome('bottom')
            await scrollTo(400)
            endGesture()
            await scrollTo(350) // up: shown
            expect(chrome.collapsed.value).toBe(false)
            endGesture()
            await scrollTo(300) // up again, a new gesture: hidden
            expect(chrome.collapsed.value).toBe(true)
        })

        it('does not show the bars again for yet another gesture in the same direction', async () => {
            makeScroller()
            const {chrome} = mountChrome('bottom')
            await scrollTo(400)
            endGesture()
            await scrollTo(350)
            endGesture()
            await scrollTo(300)
            endGesture()
            await scrollTo(250)
            expect(chrome.collapsed.value).toBe(true)
        })

        it('shows the bars on every reversal, in either direction', async () => {
            makeScroller()
            const {chrome} = mountChrome('bottom')
            await scrollTo(400)
            endGesture()
            await scrollTo(350) // up after down: a reversal
            expect(chrome.collapsed.value).toBe(false)
            endGesture()
            await scrollTo(300) // up again: hidden
            expect(chrome.collapsed.value).toBe(true)
            endGesture()
            await scrollTo(340) // down after up: a reversal too
            expect(chrome.collapsed.value).toBe(false)
            endGesture()
            await scrollTo(290) // up after down: a reversal again
            expect(chrome.collapsed.value).toBe(false)
        })

        it('keeps the bars shown through a whole long flick down after a scroll up, just as for a flick up', async () => {
            makeScroller()
            const header = mountChrome('top')
            const footer = mountChrome('bottom')
            await scrollTo(400)
            endGesture()
            await scrollTo(300) // up: a reversal, shown
            endGesture()
            for (const y of [320, 360, 410, 470, 530]) {
                await scrollTo(y) // down after up: a reversal, shown for the whole flick
                expect(header.chrome.collapsed.value).toBe(false)
            }
            expect(footer.chrome.collapsed.value).toBe(false)
        })

        it('hides the bars again when a down gesture follows the down gesture that showed them', async () => {
            makeScroller()
            const {chrome} = mountChrome('bottom')
            await scrollTo(400)
            endGesture()
            await scrollTo(300)
            endGesture()
            await scrollTo(350) // down after up: shown
            expect(chrome.collapsed.value).toBe(false)
            endGesture()
            await scrollTo(400) // down again, a new gesture: hidden
            expect(chrome.collapsed.value).toBe(true)
        })

        it('counts a change of direction without a pause as a new gesture, showing the bars on each', async () => {
            makeScroller()
            const {chrome} = mountChrome('bottom')
            await scrollTo(300)
            expect(chrome.collapsed.value).toBe(true)
            await scrollTo(250) // reversal straight away, no pause
            expect(chrome.collapsed.value).toBe(false)
            await scrollTo(300) // and straight back down: another reversal
            expect(chrome.collapsed.value).toBe(false)
        })

        it('still shows a footer in full at the bottom edge, whatever the gesture says', async () => {
            makeScroller()
            const {chrome} = mountChrome('bottom')
            await scrollTo(200)
            expect(chrome.collapsed.value).toBe(true)
            await scrollTo(500)
            expect(chrome.collapsed.value).toBe(false)
        })

        it('keeps the header full at the top edge and collapses it once the same gesture has moved off the edge', async () => {
            makeScroller()
            const {chrome} = mountChrome('top')
            await scrollTo(3)
            expect(chrome.collapsed.value).toBe(false)
            await scrollTo(60)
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

    it('leaves no timer behind when the bar is unmounted mid-gesture', async () => {
            makeScroller()
            const {wrapper} = mountChrome('top')
            await scrollTo(200)
            wrapper.unmount()
            expect(vi.getTimerCount()).toBe(0)
        })
    })

    it('brings a collapsed bar back when it stops being collapsible, e.g. the window is resized to desktop', async () => {
        makeScroller()
        const collapsible = ref(true)
        const {chrome} = mountChrome('top', collapsible)
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(true)
        collapsible.value = false
        await nextTick()
        expect(chrome.collapsed.value).toBe(false)
    })

    it('stops reacting once the bar is unmounted', async () => {
        makeScroller()
        const {chrome, wrapper} = mountChrome('top')
        wrapper.unmount()
        await scrollTo(200)
        expect(chrome.collapsed.value).toBe(false)
    })
})
