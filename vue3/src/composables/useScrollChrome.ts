import {onScopeDispose, computed, InjectionKey, MaybeRefOrGetter, onBeforeUnmount, onMounted, Ref, ref, toValue, watch} from 'vue'

/** distance in px from an edge of the content that still counts as being at that edge */
const EDGE_TOLERANCE = 4
/** px there has to be to scroll before a bar steps aside: with less, hiding it gains almost nothing (about a quarter of a phone screen) */
export const MIN_SCROLL_TO_HIDE = 200
/** a container (a dialog, a page) that owns the scrolling element provides it under this key, so the bars inside need not search for it */
export const SCROLL_CHROME_SCROLLER_KEY: InjectionKey<Ref<HTMLElement | null>> = Symbol('scrollChromeScroller')

/** px a scroll has to go the other way to count as a change of direction, not the wobble of a resting finger */
const TURN_DISTANCE = 8
/** ms without any scrolling after which a half-hidden bar settles to the nearer state */
export const SETTLE_DELAY = 150
/** ms during which the scroll a page makes itself (told with ignoreNextScroll) is ignored */
const IGNORE_WINDOW = 100
/** ms a settling bar takes to get there (the length of the transition it is given meanwhile) */
export const SETTLE_DURATION = 200

/** the bars at the bottom of the page that follow its scroll (a list's paging bar, the app's navigation under it) */
const pageBottomBars = new Set<() => void>()

/** px the app's bottom navigation has moved off the screen; the bars of a page that sit on it move down by as much */
export const bottomNavOffset = ref(0)

/** what each bar that follows the page does to sit out a scroll the page makes itself */
const pageScrollIgnores = new Set<() => void>()

/** tells every bar of the page, and the app's own, that the next scroll is the page's doing and not the user's */
export function ignorePageScrolls() {
    pageScrollIgnores.forEach(ignore => ignore())
}

/** how many bars at the bottom of the page have a peek button of their own */
export const pageBottomButtons = ref(0)

/** brings back every bar at the bottom of the page: they are stacked, so one opened without the others floats over the page */
export function expandPageBottomBars() {
    pageBottomBars.forEach(expand => expand())
}

/** the nearest ancestor that scrolls vertically, the dialog's card or its body, or null if none does */
function findScrollParent(element: HTMLElement): HTMLElement | null {
    let node = element.parentElement
    while (node) {
        const overflowY = getComputedStyle(node).overflowY
        if (overflowY === 'auto' || overflowY === 'scroll') {
            return node
        }
        node = node.parentElement
    }
    return null
}

/**
 * Lets the header or footer of something that scrolls (a dialog's card, or the page) step aside. Scrolling takes the bar with it, one to
 * one, clamped to the bar's own height. Every change of direction shows the whole bar at once, for the rest of that swipe; the next swipe
 * the same way takes it away again.
 * At the bar's own edge (the top for a header, the bottom for a footer) it is always fully shown, at once, so a footer's Save is reachable
 * at the end of the content. When the scrolling stops, a half-hidden bar settles to the nearer state, with a transition (`settling`);
 * while the scroll drives it there is none.
 *
 * @param root the bar's element; the nearest scrolling ancestor of it is the one followed
 * @param edge the edge of the container the bar sits at
 * @param collapsible whether the bar may hide at all (mobile); when false it only reports whether to draw a divider
 * @param explicitScroller the element that scrolls, when the container knows it; otherwise the nearest scrolling ancestor of the bar
 * @param travel how many px the bar has to move to be out of sight (its height); unknown (before layout, jsdom) it is 1px, so the bar hides at
 *   the first pixel scrolled down and shows at the first pixel back
 * @returns hidden how many px the bar is out of sight, collapsed whether it is fully out of sight, settling whether it is settling (and
 *   so should animate), divider whether content has scrolled away from the bar, expand to bring it back, ignoreNextScroll for a scroll the page makes itself, onPage whether the page itself
 *   scrolls, atEdge whether the bar is at its own edge
 */
export function useScrollChrome(
    root: Readonly<Ref<HTMLElement | null>>,
    edge: 'top' | 'bottom',
    collapsible: MaybeRefOrGetter<boolean> = true,
    explicitScroller?: MaybeRefOrGetter<HTMLElement | null | undefined>,
    travel?: MaybeRefOrGetter<number | undefined>,
) {
    const scroller = ref<HTMLElement | null>(null)
    // the page itself scrolls (a page, not a dialog): its scroll events fire on the window, and the bar sits above the app's fixed bars
    const onPage = ref(false)
    // how far the bar has been moved out of sight; it can be more than the bar is high (a bar told to start hidden before it was measured), so
    // what is reported is clamped to the height
    const rawHidden = ref(0)
    const settling = ref(false)
    const overflowing = ref(false)
    const atTop = ref(true)
    const atBottom = ref(false)

    let lastTop = 0
    // how far the scrolling has gone in the direction it is going now (negative up)
    let run = 0
    // the way the content is going (1 down, -1 up), 0 while the bar rests at its own edge and any way takes it away
    let heading = 0
    // the bar is shown because the scrolling turned round: it stays for the rest of that swipe
    let shownByTurn = false
    let swipeTimer: ReturnType<typeof setTimeout> | undefined
    let settleTimer: ReturnType<typeof setTimeout> | undefined
    let settlingTimer: ReturnType<typeof setTimeout> | undefined
    let ignoreTimer: ReturnType<typeof setTimeout> | undefined
    let ignoring = false

    const travelPx = () => Math.max(1, toValue(travel) ?? 0)
    const hidden = computed(() => Math.min(rawHidden.value, travelPx()))
    const collapsed = computed(() => hidden.value >= travelPx())
    const atEdge = computed(() => (edge === 'top' ? atTop.value : atBottom.value))
    const divider = computed(() => overflowing.value && !atEdge.value)

    function measure() {
        const element = scroller.value
        if (!element) {
            return
        }
        overflowing.value = element.scrollHeight > element.clientHeight + 1
        atTop.value = element.scrollTop <= EDGE_TOLERANCE
        atBottom.value = element.scrollTop >= element.scrollHeight - element.clientHeight - EDGE_TOLERANCE
    }

    function clearTimers() {
        clearTimeout(settleTimer)
        clearTimeout(settlingTimer)
        clearTimeout(ignoreTimer)
        clearTimeout(swipeTimer)
        ignoring = false
    }

    /** moves the bar to a state with a transition (it settles there), for as long as the transition takes */
    function settleTo(value: number) {
        settling.value = true
        rawHidden.value = value
        clearTimeout(settlingTimer)
        settlingTimer = setTimeout(() => {
            settling.value = false
        }, SETTLE_DURATION)
    }

    function settle() {
        const total = travelPx()
        if (hidden.value > 0 && hidden.value < total) {
            settleTo(hidden.value >= total / 2 ? total : 0)
        }
    }

    function onScroll() {
        const element = scroller.value
        if (!element) {
            return
        }
        measure()

        const delta = element.scrollTop - lastTop
        lastTop = element.scrollTop
        if (ignoring) {
            return // the page scrolled itself: the content is where it put it, the bar stays as it is
        }
        if (delta === 0) {
            return // no movement is not scrolling (rubber-banding, repeated events)
        }

        run = Math.sign(delta) === Math.sign(run) ? run + delta : delta
        if (!toValue(collapsible) || element.scrollHeight - element.clientHeight <= MIN_SCROLL_TO_HIDE || atEdge.value) {
            // at its own edge a bar is fully shown, at once: it is where the content leaves room for it, so there is nothing to slide into
            clearTimers()
            settling.value = false
            shownByTurn = false
            // the way the edge was reached is remembered, so turning back from it is a change of direction like any other
            heading = Math.sign(delta)
            rawHidden.value = 0
            return
        }
        // a swipe lasts until the scrolling stops
        clearTimeout(swipeTimer)
        swipeTimer = setTimeout(() => {
            shownByTurn = false
        }, SETTLE_DELAY)

        const way = Math.sign(delta)
        if (heading !== 0 && way !== heading) {
            // never more than the bar's own travel: scrolling a whole bar back is no wobble
            if (Math.abs(run) >= Math.min(TURN_DISTANCE, travelPx())) {
                heading = way
                shownByTurn = true
                clearTimeout(settleTimer)
                if (rawHidden.value > 0) settleTo(0)
            }
            return
        }
        heading = way
        // a bar that is already out of sight is left alone, so a transition on its way there is not cut short
        if (shownByTurn || rawHidden.value >= travelPx()) {
            return
        }
        clearTimeout(settleTimer)
        clearTimeout(settlingTimer)
        settling.value = false
        rawHidden.value = Math.min(hidden.value + Math.abs(delta), travelPx())
        settleTimer = setTimeout(settle, SETTLE_DELAY)
    }

    /** the page is about to scroll itself (a list scrolls today into place): that is not the user scrolling, so the bar does not follow it */
    function ignoreNextScroll() {
        ignoring = true
        clearTimeout(ignoreTimer)
        ignoreTimer = setTimeout(() => {
            ignoring = false
        }, IGNORE_WINDOW)
    }

    /**
     * Hides the bar at once, whatever its height turns out to be: for a bar that appears after the page's head has scrolled away, which
     * must not pop in while the user is scrolling down (scrolling up then brings it back by the distance, as ever)
     */
    function hideNow() {
        if (!toValue(collapsible)) {
            return
        }
        clearTimers()
        settling.value = false
        heading = 1
        rawHidden.value = Number.MAX_SAFE_INTEGER
    }

    function expand() {
        clearTimeout(settleTimer)
        settleTo(0)
    }

    let stopListening: (() => void) | null = null
    // the content can grow after the dialog opened (data arriving, a section unfolding), which changes whether there is anything to scroll
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)

    function stop() {
        pageBottomBars.delete(expand)
        stopListening?.()
        stopListening = null
        resizeObserver?.disconnect()
        clearTimers()
    }

    function findScroller() {
        // the scroller a container hands over wins, but only if the bar is really inside it: injection follows the component tree, a
        // dialog teleports its DOM, so a dialog nested in another's body would otherwise follow the outer card. Else the nearest
        // scrolling ancestor is followed.
        const given = toValue(explicitScroller)
        const found = root.value ? (given && given.contains(root.value) ? given : findScrollParent(root.value)) : null
        // the document scrolls the page, whether the html or the body element is the one set to scroll
        const isPage = found === document.documentElement || found === document.body
        const element = isPage ? (document.scrollingElement ?? document.documentElement) as HTMLElement : found
        // mounting resolves the scroller twice (on mount and when the root ref is set): finding the same one again changes nothing
        if (element === scroller.value) {
            return
        }
        stop()
        // a different scroller, or none, starts afresh: nothing of the old one's scrolling carries over
        rawHidden.value = 0
        settling.value = false
        shownByTurn = false
        heading = 0
        run = 0
        scroller.value = element
        onPage.value = isPage
        if (isPage && edge === 'bottom') {
            pageBottomBars.add(expand)
        }
        if (element) {
            // listens right away, not on the next flush, so no scroll is missed between finding the container and listening to it
            const target: EventTarget = isPage ? window : element
            target.addEventListener('scroll', onScroll, {passive: true})
            stopListening = () => target.removeEventListener('scroll', onScroll)
            resizeObserver?.observe(element)
            Array.from(element.children).forEach(child => resizeObserver?.observe(child))
        }
        lastTop = element?.scrollTop ?? 0
        measure()
    }

    onMounted(findScroller)
    watch(root, findScroller, {flush: 'post'})
    // a container's card only exists once it has rendered, which can be after the bar inside it mounted
    watch(() => toValue(explicitScroller), findScroller, {flush: 'post'})
    // e.g. the window is resized from phone to desktop width while a bar is hidden: it must not stay out of sight
    watch(() => toValue(collapsible), isCollapsible => {
        if (!isCollapsible) {
            rawHidden.value = 0
        }
    })
    onBeforeUnmount(stop)

    const ignoreIfOnPage = () => {
        if (onPage.value) ignoreNextScroll()
    }
    pageScrollIgnores.add(ignoreIfOnPage)
    onScopeDispose(() => pageScrollIgnores.delete(ignoreIfOnPage))

    return {hidden, collapsed, settling, divider, expand, hideNow, ignoreNextScroll, onPage, atEdge}
}
