/**
 * Each tab of a page has its own scroll depth: going to another tab and back finds the first where it was left, and a tab not
 * visited before starts at the top.
 */
import {describe, expect, it} from 'vitest'
import {nextTick, ref} from 'vue'
import {useTabScroll} from '@/composables/useTabScroll'

function scrollerAt() {
    const element = document.createElement('div')
    let top = 0
    Object.defineProperty(element, 'scrollTop', {configurable: true, get: () => top, set: (v: number) => { top = v }})
    return element
}

describe('useTabScroll', () => {
    it('keeps the scroll depth of each tab, and starts a new tab at the top', async () => {
        const scroller = scrollerAt()
        const tab = ref('book')
        useTabScroll(tab, () => scroller)

        scroller.scrollTop = 300
        tab.value = 'stock'
        await nextTick()
        await nextTick()
        expect(scroller.scrollTop).toBe(0)

        scroller.scrollTop = 80
        tab.value = 'book'
        await nextTick()
        await nextTick()
        expect(scroller.scrollTop).toBe(300)

        tab.value = 'stock'
        await nextTick()
        await nextTick()
        expect(scroller.scrollTop).toBe(80)
    })
})
