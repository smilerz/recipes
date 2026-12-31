import {describe, expect, it} from 'vitest'
import {peekGap} from '@/utils/row_peek'

/** items of the given widths, side by side with no gap */
function items(...widths: number[]) {
    let left = 0
    return widths.map(width => {
        const item = {left, width}
        left += width
        return item
    })
}

/** where the items end up once every gap between them has grown by `gap` */
function spaced(list: { left: number, width: number }[], gap: number) {
    return list.map((item, index) => ({left: item.left + gap * index, width: item.width}))
}

/** whether an item is cut by the edge with enough of it still showing under the fade to be seen */
function peeks(list: { left: number, width: number }[], edge: number) {
    return list.some(item => item.left <= edge - 40 && item.left + item.width >= edge + 16)
}

describe('peekGap', () => {
    it('adds nothing to a row that fits', () => {
        expect(peekGap(items(100, 100), 300)).toBe(0)
    })

    it('adds nothing when an item is already cut by the edge and well in view', () => {
        expect(peekGap(items(100, 100, 100, 100), 250)).toBe(0)
    })

    // the edge falls where one item ends and the next begins: nothing shows that the row goes on
    it('widens the gaps until an item is cut when the edge falls between two', () => {
        const row = items(100, 100, 100, 100, 100)
        const gap = peekGap(row, 300)
        expect(gap).toBeGreaterThan(0)
        expect(peeks(spaced(row, gap), 300)).toBe(true)
    })

    // a sliver under the fade is as good as nothing
    it('widens the gaps when only a sliver of the next item would show', () => {
        const row = items(100, 100, 100, 100)
        const gap = peekGap(row, 215)
        expect(gap).toBeGreaterThan(0)
        expect(peeks(spaced(row, gap), 215)).toBe(true)
    })

    it('leaves the first item alone, having no gap before it to widen', () => {
        expect(peekGap(items(100, 100), 100)).toBe(0)
    })
})

describe('peekGap with nothing to widen', () => {
    it('adds nothing to an empty row', () => {
        expect(peekGap([], 300)).toBe(0)
    })

    // every item but the first starts too near the edge to be pushed past it
    it('adds nothing when only the first item starts well inside the edge', () => {
        expect(peekGap(items(20, 100), 30)).toBe(0)
    })

    // the last item well inside the edge ends at 300: three gaps before it make up the 16px it has to reach past
    it('shares what the last item inside is short by among the gaps before it', () => {
        expect(peekGap(items(100, 100, 50, 50, 100), 300)).toBeCloseTo(16 / 3)
    })
})
