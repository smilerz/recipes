import {computed, InjectionKey, MaybeRefOrGetter, onBeforeUnmount, onMounted, Ref, ref, toValue, watch} from 'vue'

/** distance in px from an edge of the content that still counts as being at that edge */
const EDGE_TOLERANCE = 4
/** a container (a dialog, later a page) that owns the scrolling element provides it under this key, so the bars inside need not search for it */
export const SCROLL_CHROME_SCROLLER_KEY: InjectionKey<Ref<HTMLElement | null>> = Symbol('scrollChromeScroller')

/** movement in px below which a scroll in the middle of the content is ignored as jitter */
const JITTER = 6
/** ms without any scrolling after which the next scroll is a new gesture; a swipe and its momentum scroll without such a pause */
export const GESTURE_GAP = 200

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
 * Lets the header or footer of a scrolling dialog step aside: the first gesture hides it; when the scrolling reverses (up or down) it
 * comes back and stays for that whole gesture (a swipe and its momentum); the next gesture in the same direction hides it again.
 * At the bar's own edge (the top for a header, the bottom for a footer) it is always full, so a footer's Save is reachable at
 * the end of the content.
 *
 * @param root the bar's element; the nearest scrolling ancestor of it is the one followed
 * @param edge the edge of the dialog the bar sits at
 * @param collapsible whether the bar may collapse at all (mobile); when false it only reports whether to draw a divider
 * @param explicitScroller the element that scrolls, when the container knows it; otherwise the nearest scrolling ancestor of the bar
 * @returns collapsed whether the bar is out of the way, divider whether content has scrolled away from the bar, expand to open it again, onPage whether the page itself is what scrolls, atEdge whether the bar is at its own edge (where it appears without sliding)
 */
export function useScrollChrome(
    root: Readonly<Ref<HTMLElement | null>>,
    edge: 'top' | 'bottom',
    collapsible: MaybeRefOrGetter<boolean> = true,
    explicitScroller?: MaybeRefOrGetter<HTMLElement | null | undefined>,
) {
    const scroller = ref<HTMLElement | null>(null)
    // the page itself scrolls (a page, not a dialog): its scroll events fire on the window, and the bar sits above the app's fixed bars
    const onPage = ref(false)
    const collapsed = ref(false)
    const overflowing = ref(false)
    const atTop = ref(true)
    const atBottom = ref(false)

    let lastTop = 0
    // a bar opened by hand survives the next gesture that would hide it, so the scroll right after the tap does not undo it
    let opened = false
    // the gesture in progress: its direction, whether it hides the bar, and the pause that ends it
    let gestureDirection: 'up' | 'down' | null = null
    let inGesture = false
    let hidesBar = false
    let gestureTimer: ReturnType<typeof setTimeout> | undefined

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

    function onScroll() {
        const element = scroller.value
        if (!element) {
            return
        }
        measure()

        const delta = element.scrollTop - lastTop
        if (delta === 0) {
            return // no movement is not scrolling up (rubber-banding, repeated events)
        }
        if (Math.abs(delta) < JITTER && !atTop.value && !atBottom.value) {
            return
        }
        lastTop = element.scrollTop

        const direction = delta > 0 ? 'down' : 'up'
        if (!inGesture || direction !== gestureDirection) {
            startGesture(direction)
        }
        clearTimeout(gestureTimer)
        gestureTimer = setTimeout(() => {
            inGesture = false
        }, GESTURE_GAP)

        collapsed.value = hidesBar && toValue(collapsible) && overflowing.value && !atEdge.value
    }

    /**
     * A change of direction (a reversal), up or down, shows the bar for that whole gesture; a new gesture in the same direction as the
     * one before hides it, as does the first gesture. So the bar appears at a reversal and is otherwise out of the way, whichever way
     * the content is going.
     */
    function startGesture(direction: 'up' | 'down') {
        const reversal = gestureDirection !== null && direction !== gestureDirection
        hidesBar = !reversal
        if (opened) {
            hidesBar = false
            opened = false
        }
        gestureDirection = direction
        inGesture = true
    }

    function expand() {
        opened = true
        collapsed.value = false
    }

    let stopListening: (() => void) | null = null
    // the content can grow after the dialog opened (data arriving, a section unfolding), which changes whether there is anything to scroll
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)

    function stop() {
        stopListening?.()
        stopListening = null
        resizeObserver?.disconnect()
        clearTimeout(gestureTimer)
        inGesture = false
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
        // a different scroller, or none, starts afresh: nothing of the old one's gestures carries over
        collapsed.value = false
        gestureDirection = null
        opened = false
        hidesBar = false
        scroller.value = element
        onPage.value = isPage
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
    // e.g. the window is resized from phone to desktop width while a bar is collapsed: it must not stay hidden
    watch(() => toValue(collapsible), isCollapsible => {
        if (!isCollapsible) {
            collapsed.value = false
        }
    })
    onBeforeUnmount(stop)

    return {collapsed, divider, expand, onPage, atEdge}
}
