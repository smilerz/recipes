/** px of a cut item that have to lie inside the row's edge to be seen through the fade */
const SHOWING = 40
/** px of it that have to lie beyond the edge for it to read as cut */
const CUT = 16

/**
 * How much wider each gap of a sideways row has to be so that its right edge cuts through an item. An edge that falls between two items,
 * or leaves only a sliver of the next, shows nothing to say the row goes on.
 *
 * @param items where each item starts and how wide it is, from the start of the row
 * @param viewport the width the row shows
 * @returns extra px per gap; 0 when the row fits, already cuts an item well, or there is no gap that would help
 */
export function peekGap(items: ReadonlyArray<{ left: number, width: number }>, viewport: number): number {
    const last = items[items.length - 1]
    if (!last || last.left + last.width <= viewport) {
        return 0
    }
    if (items.some(item => item.left <= viewport - SHOWING && item.left + item.width >= viewport + CUT)) {
        return 0
    }
    // push the last item that starts well inside the edge until it reaches past it
    for (let index = items.length - 1; index > 0; index--) {
        const item = items[index]!
        if (item.left <= viewport - SHOWING) {
            return Math.max(0, (viewport + CUT - item.left - item.width) / index)
        }
    }
    return 0
}
