/**
 * A scrolling container for tests of things that follow a scroll. jsdom has no layout, so the container reports the sizes and the scroll
 * position a browser would, and `scrollTo` moves it and fires the scroll event.
 */
import {nextTick} from 'vue'

export const CONTENT = {scrollHeight: 1000, clientHeight: 500} // 500px to scroll
export const FITS = {scrollHeight: 400, clientHeight: 400}

let scroller: HTMLElement | undefined
let top = 0

export function makeScroller(size = CONTENT, overflowY = 'auto'): HTMLElement {
    removeScroller()
    const element = document.createElement('div')
    element.style.overflowY = overflowY
    document.body.appendChild(element)
    return adoptScroller(element, size)
}

/** makes an element that is already in the page (e.g. a card a component rendered) report the sizes and scroll position of a scroller */
export function adoptScroller(element: HTMLElement, size = CONTENT): HTMLElement {
    top = 0
    Object.defineProperty(element, 'scrollHeight', {configurable: true, get: () => size.scrollHeight})
    Object.defineProperty(element, 'clientHeight', {configurable: true, get: () => size.clientHeight})
    Object.defineProperty(element, 'scrollTop', {configurable: true, get: () => top, set: (v: number) => { top = v }})
    scroller = element
    return element
}

/** an element inside the scroller, `levels` plain wrappers down, to attach a mounted component to */
export function scrollerHost(levels = 0): HTMLElement {
    let parent: HTMLElement = scroller!
    for (let i = 0; i < levels; i++) {
        const wrapper = document.createElement('div')
        parent.appendChild(wrapper)
        parent = wrapper
    }
    const host = document.createElement('div')
    parent.appendChild(host)
    return host
}

export async function scrollTo(y: number) {
    top = y
    scroller!.dispatchEvent(new Event('scroll'))
    await nextTick()
}

export function removeScroller() {
    scroller?.remove()
    scroller = undefined
}
