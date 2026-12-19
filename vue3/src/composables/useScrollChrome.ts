import {computed, InjectionKey, MaybeRefOrGetter, onBeforeUnmount, onMounted, onScopeDispose, Ref, ref, shallowReactive, shallowRef, toValue, watch} from 'vue'

/** distance in px from an end of the content that still counts as being at it */
const EDGE_TOLERANCE = 4
/** px there has to be to scroll before the bars step aside: with less, hiding them gains almost nothing (about a quarter of a phone screen) */
export const MIN_SCROLL_TO_HIDE = 200
/** a container (a dialog, a page) that owns the scrolling element provides it under this key, so the bars inside need not search for it */
export const SCROLL_CHROME_SCROLLER_KEY: InjectionKey<Ref<HTMLElement | null>> = Symbol('scrollChromeScroller')
/** a dialog that decides for itself whether its bars step aside provides that here */
export const SCROLL_CHROME_PEEK_KEY: InjectionKey<Ref<boolean | undefined>> = Symbol('scrollChromePeek')
/** the same for the page being shown (its route's `meta.peek`): true or false overrides the rule, undefined leaves it */
export const pagePeek = ref<boolean | undefined>(undefined)

/** px a scroll has to go one way to count: not the wobble of a resting finger */
const TURN_DISTANCE = 8
/** ms without any scrolling after which a swipe is over */
export const SWIPE_END_DELAY = 150
/** ms during which the scroll a page makes itself (told with ignoreNextScroll) is ignored */
const IGNORE_WINDOW = 100

/** scroll events one way a finger has to make before that is a turn: one event the other way is a slip */
const TURN_MOVES_TOUCH = 2
/** notches of the wheel, or presses of an arrow key, one way before that is a turn: each of them is a deliberate move */
const TURN_MOVES_DISCRETE = 3

/** what moved the content last: a finger, or a wheel or a key whose every notch or press counts as one move */
const input = {kind: 'touch' as 'touch' | 'discrete', way: 0, moves: 0}
let listeningForInput = false
/** ms without a notch or a press after which the count of them starts again */
const DISCRETE_MOVES_WINDOW = 600
let inputTimer: ReturnType<typeof setTimeout> | undefined

/** forgets what moved the content: for the tests, which share the one page */
export function resetScrollInput() {
    clearTimeout(inputTimer)
    input.kind = 'touch'
    input.way = 0
    input.moves = 0
}

function countDiscreteMove(way: number) {
    input.kind = 'discrete'
    input.moves = way === input.way ? input.moves + 1 : 1
    input.way = way
    clearTimeout(inputTimer)
    inputTimer = setTimeout(() => {
        input.moves = 0
    }, DISCRETE_MOVES_WINDOW)
}

const KEY_WAYS: Record<string, number> = {ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1}

/** one listener for the whole page: a scroll event does not say what caused it */
function listenForInput() {
    if (listeningForInput || typeof window === 'undefined') {
        return
    }
    listeningForInput = true
    window.addEventListener('wheel', event => countDiscreteMove(Math.sign(event.deltaY)), {passive: true, capture: true})
    window.addEventListener('keydown', event => {
        const way = KEY_WAYS[event.key]
        if (way) {
            countDiscreteMove(way)
        }
    }, {passive: true, capture: true})
    window.addEventListener('touchstart', () => {
        input.kind = 'touch'
    }, {passive: true, capture: true})
}

/** px the app's bottom navigation has moved off the screen; the bars of a page that sit on it move down by as much */
export const bottomNavOffset = ref(0)

/** how many bars are pinned to the top of the page, not counting a head that gives way to them (see PageHeader) */
export const pageTopBars = ref(0)

/** how many bars at the bottom of the page have a peek button of their own */
export const pageBottomButtons = ref(0)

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

interface Member {
    edge: 'top' | 'bottom'
    /** whether the bar holds something worth getting out of the way: the others only move along */
    counts: () => boolean
    peek: () => boolean | undefined
}

/**
 * The one switch of a scrolling element: every bar on it is away or shown together, never part way. The first scroll down sends them away;
 * a change of direction, up or down, brings them back for the rest of that swipe; the next swipe the same way sends them away again. At
 * either end of the content they are shown.
 */
function createScrollSwitch(element: HTMLElement, isPage: boolean) {
    const members = shallowReactive(new Set<Member>())
    const away = ref(false)
    const room = ref(0)
    const atTop = ref(true)
    const atBottom = ref(false)
    /** whether a bar sits at the bottom of this screen: its small button is the one way back for every bar, a header's own is then not needed */
    const hasBottomBar = computed(() => [...members].some(member => member.edge === 'bottom'))

    listenForInput()
    let lastTop = element.scrollTop
    // how many scroll events in a row have gone the way they go now
    let streak = 0
    // how far the scrolling has gone in the direction it is going now (negative up)
    let run = 0
    // the way the content is going (1 down, -1 up), 0 before it has gone anywhere
    let heading = 0
    // the bars are shown because the scrolling turned round: they stay for the rest of that swipe
    let shownByTurn = false
    let swipeTimer: ReturnType<typeof setTimeout> | undefined
    let ignoreTimer: ReturnType<typeof setTimeout> | undefined
    let ignoring = false

    /** whether the bars of this screen step aside at all */
    function enabled(): boolean {
        const said = isPage ? pagePeek.value : [...members].map(member => member.peek()).find(peek => peek !== undefined)
        if (said !== undefined) {
            return said
        }
        return room.value > MIN_SCROLL_TO_HIDE && [...members].some(member => member.counts())
    }

    function measure() {
        room.value = element.scrollHeight - element.clientHeight
        atTop.value = element.scrollTop <= EDGE_TOLERANCE
        atBottom.value = element.scrollTop >= room.value - EDGE_TOLERANCE
    }

    function show() {
        clearTimeout(swipeTimer)
        shownByTurn = false
        away.value = false
    }

    function onScroll() {
        measure()
        const delta = element.scrollTop - lastTop
        lastTop = element.scrollTop
        if (ignoring) {
            return // the page scrolled itself: the content is where it put it, the bars stay as they are
        }
        if (delta === 0) {
            return // no movement is not scrolling (rubber-banding, repeated events)
        }
        const way = Math.sign(delta)
        streak = way === Math.sign(run) ? streak + 1 : 1
        run = way === Math.sign(run) ? run + delta : delta

        if (!enabled() || atTop.value || atBottom.value) {
            show()
            // the way the end was reached is remembered, so turning back from it is a change of direction like any other
            heading = way
            return
        }
        // a swipe lasts until the scrolling stops
        clearTimeout(swipeTimer)
        swipeTimer = setTimeout(() => {
            shownByTurn = false
        }, SWIPE_END_DELAY)

        const counted = Math.abs(run) >= TURN_DISTANCE
        const meant = input.kind === 'touch' ? streak >= TURN_MOVES_TOUCH : input.way === way && input.moves >= TURN_MOVES_DISCRETE
        if (heading !== 0 && way !== heading) {
            if (counted && meant) {
                heading = way
                shownByTurn = true
                away.value = false
            }
            return
        }
        heading = way
        if (counted && !shownByTurn) {
            away.value = true
        }
    }

    /** the page is about to scroll itself (a list scrolls today into place): that is not the user scrolling, so the bars do not follow it */
    function ignoreNextScroll() {
        ignoring = true
        clearTimeout(ignoreTimer)
        ignoreTimer = setTimeout(() => {
            ignoring = false
        }, IGNORE_WINDOW)
    }

    function hide() {
        clearTimeout(swipeTimer)
        shownByTurn = false
        heading = 1
        away.value = true
    }

    // listens right away, not on the next flush, so no scroll is missed between finding the element and listening to it
    const target: EventTarget = isPage ? window : element
    target.addEventListener('scroll', onScroll, {passive: true})
    // the content can grow after the screen opened (data arriving, a section unfolding), which changes whether there is anything to scroll
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    resizeObserver?.observe(element)
    Array.from(element.children).forEach(child => resizeObserver?.observe(child))
    measure()

    function dispose() {
        target.removeEventListener('scroll', onScroll)
        resizeObserver?.disconnect()
        clearTimeout(swipeTimer)
        clearTimeout(ignoreTimer)
    }

    return {members, away, room, atTop, atBottom, hasBottomBar, enabled, measure, show, hide, ignoreNextScroll, dispose}
}

type ScrollSwitch = ReturnType<typeof createScrollSwitch>

const switches = new Map<HTMLElement, ScrollSwitch>()
let pageSwitch: ScrollSwitch | null = null

/** tells the bars of the page, and the app's own, that the next scroll is the page's doing and not the user's */
export function ignorePageScrolls() {
    pageSwitch?.ignoreNextScroll()
}

/** brings back every bar of the page */
export function showPageBars() {
    pageSwitch?.show()
}

/**
 * Lets the header or footer of something that scrolls (a dialog's card, or the page) step aside, by the one switch that all the bars of
 * that element share (see createScrollSwitch). They only step aside where there is more than 200px to scroll and at least one of them
 * counts, unless the screen says otherwise (`peek`).
 *
 * @param root the bar's element; the nearest scrolling ancestor of it is the one followed
 * @param edge the edge of the container the bar sits at
 * @param collapsible whether the bar may hide at all (mobile); when false it only reports whether to draw a divider
 * @param explicitScroller the element that scrolls, when the container knows it; otherwise the nearest scrolling ancestor of the bar
 * @param travel how many px the bar has to move to be out of sight (its height); unknown (before layout, jsdom) it is 1px
 * @param options counts: whether the bar holds something worth getting out of the way (a bar with only Back, or the app's navigation,
 *   only moves along); peek: the screen's own say in whether its bars step aside (for a page, `pagePeek` is used)
 * @returns bottomBarOnScreen whether a bar at the bottom of the same screen offers the way back, hidden how many px the bar is out of sight, collapsed whether it is out of sight, enabled whether the bars of the screen step
 *   aside, divider whether content has scrolled away from the bar, expand to bring the bars back, ignoreNextScroll for a scroll the page
 *   makes itself, onPage whether the page itself scrolls, atEdge whether the bar is at its own edge
 */
export function useScrollChrome(
    root: Readonly<Ref<HTMLElement | null>>,
    edge: 'top' | 'bottom',
    collapsible: MaybeRefOrGetter<boolean> = true,
    explicitScroller?: MaybeRefOrGetter<HTMLElement | null | undefined>,
    travel?: MaybeRefOrGetter<number | undefined>,
    options: {counts?: MaybeRefOrGetter<boolean>, peek?: MaybeRefOrGetter<boolean | undefined>} = {},
) {
    const current = shallowRef<ScrollSwitch | null>(null)
    // the page itself scrolls (a page, not a dialog): its scroll events fire on the window, and the bar sits above the app's fixed bars
    const onPage = ref(false)
    let scroller: HTMLElement | null = null

    const member: Member = {
        edge,
        counts: () => toValue(options.counts) ?? true,
        peek: () => toValue(options.peek),
    }

    const enabled = computed(() => current.value?.enabled() ?? false)
    const collapsed = computed(() => toValue(collapsible) && enabled.value && current.value!.away.value)
    const hidden = computed(() => (collapsed.value ? Math.max(1, toValue(travel) ?? 0) : 0))
    const atEdge = computed(() => {
        if (!current.value) return edge === 'top'
        return edge === 'top' ? current.value.atTop.value : current.value.atBottom.value
    })
    const bottomBarOnScreen = computed(() => current.value?.hasBottomBar.value ?? false)
    const divider = computed(() => !!current.value && current.value.room.value > 1 && !atEdge.value)

    function leave() {
        const left = current.value
        if (!left) {
            return
        }
        left.members.delete(member)
        current.value = null
        if (left.members.size === 0) {
            left.dispose()
            switches.delete(scroller!)
            if (pageSwitch === left) pageSwitch = null
        }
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
        if (element === scroller) {
            return
        }
        leave()
        scroller = element
        onPage.value = isPage
        if (!element) {
            return
        }
        let joined = switches.get(element)
        if (!joined) {
            joined = createScrollSwitch(element, isPage)
            switches.set(element, joined)
            if (isPage) pageSwitch = joined
        }
        joined.members.add(member)
        joined.measure()
        current.value = joined
    }

    onMounted(findScroller)
    watch(root, findScroller, {flush: 'post'})
    // a container's card only exists once it has rendered, which can be after the bar inside it mounted
    watch(() => toValue(explicitScroller), findScroller, {flush: 'post'})
    onBeforeUnmount(leave)
    onScopeDispose(leave)

    /** the page is about to scroll itself: see ignorePageScrolls */
    function ignoreNextScroll() {
        current.value?.ignoreNextScroll()
    }

    /** Sends the bars away at once: for a bar that appears after the page's head has scrolled away, which must not pop in while the user is
     * scrolling down */
    function hideNow() {
        if (toValue(collapsible)) {
            current.value?.hide()
        }
    }

    function expand() {
        current.value?.show()
    }

    return {hidden, collapsed, enabled, divider, expand, hideNow, ignoreNextScroll, onPage, atEdge, bottomBarOnScreen}
}
