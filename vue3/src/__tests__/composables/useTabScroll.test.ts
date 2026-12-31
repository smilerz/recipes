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

    it('puts the first tab, and no tab at all, at the top', async () => {
        const scroller = scrollerAt()
        const tab = ref<string | undefined>(undefined)
        useTabScroll(tab, () => scroller)

        scroller.scrollTop = 300
        tab.value = 'book'
        await nextTick()
        await nextTick()
        expect(scroller.scrollTop).toBe(0)

        scroller.scrollTop = 120
        tab.value = undefined
        await nextTick()
        await nextTick()
        expect(scroller.scrollTop).toBe(0)
    })

    it('does nothing while there is no scroller, and keeps what it remembered', async () => {
        const scroller = scrollerAt()
        let present = true
        const tab = ref('book')
        useTabScroll(tab, () => present ? scroller : null)
        scroller.scrollTop = 300
        tab.value = 'stock'
        await nextTick()
        await nextTick()

        present = false
        scroller.scrollTop = 50
        tab.value = 'log'
        await nextTick()
        await nextTick()
        expect(scroller.scrollTop).toBe(50)

        present = true
        tab.value = 'book'
        await nextTick()
        await nextTick()
        expect(scroller.scrollTop).toBe(300)
    })
})
