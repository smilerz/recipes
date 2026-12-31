/**
 * Regression coverage for useSwipeGesture.
 *
 * Characterization tests for the swipe-gesture state machine:
 * direction lock, threshold boundary, rubber-band cap, armed-ratio
 * full-swipe callback, and the snap/document-listener lifecycle.
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {effectScope, type EffectScope, nextTick, ref} from 'vue'
import {useSwipeGesture, SLOT_WIDTH} from '@/composables/useSwipeGesture'

// the composable registers onScopeDispose, so it runs inside an effect scope, as it does inside a component; the scopes are stopped after each test
const scopes: EffectScope[] = []
function inScope<T>(fn: () => T): T {
    const scope = effectScope()
    scopes.push(scope)
    return scope.run(fn)!
}
afterEach(() => {
    scopes.splice(0).forEach(scope => scope.stop())
})

const SWIPE_THRESHOLD = 64  // mirrors the constant inside the composable
const ARMED_RATIO = 0.55
const VIEWPORT = 1000

function touch(clientX: number, clientY: number): TouchEvent {
    return {touches: [{clientX, clientY}]} as unknown as TouchEvent
}

describe('useSwipeGesture', () => {
    let originalInnerWidth: number

    beforeEach(() => {
        originalInnerWidth = window.innerWidth
        Object.defineProperty(window, 'innerWidth', {configurable: true, value: VIEWPORT, writable: true})
    })

    afterEach(() => {
        Object.defineProperty(window, 'innerWidth', {configurable: true, value: originalInnerWidth, writable: true})
    })

    describe('enabled gating', () => {
        it('onTouchStart is a no-op when disabled', () => {
            const g = inScope(() => useSwipeGesture(ref(false), ref(2), ref(2)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(200, 0), 1)
            expect(g.isSwiping(1)).toBe(false)
            expect(g.getSwipeTransform(1)).toBe('translateX(0)')

            // a touch that started while disabled is not picked up when the gesture is enabled mid-way
            const enabled = ref(false)
            const late = inScope(() => useSwipeGesture(enabled, ref(2), ref(2)))
            late.onTouchStart(touch(0, 0), 1)
            enabled.value = true
            late.onTouchMove(touch(200, 0), 1)
            expect(late.isSwiping(1)).toBe(false)
        })

        it('onTouchMove is a no-op when disabled', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(2), ref(2)))
            g.onTouchStart(touch(0, 0), 1)
            // an instance that never saw the start ignores the move
            const g2 = inScope(() => useSwipeGesture(ref(false), ref(2), ref(2)))
            g2.onTouchMove(touch(200, 0), 1)
            expect(g2.isSwiping(1)).toBe(false)

            // the same instance, disabled between the start and the move
            const enabled = ref(true)
            const same = inScope(() => useSwipeGesture(enabled, ref(2), ref(2)))
            same.onTouchStart(touch(0, 0), 1)
            enabled.value = false
            same.onTouchMove(touch(200, 0), 1)
            expect(same.isSwiping(1)).toBe(false)
            expect(same.getSwipeTransform(1)).toBe('translateX(0)')
        })
    })

    describe('direction lock', () => {
        it('vertical drag does NOT swipe', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(2), ref(2)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(0, 50), 1)  // vertical drag locks to vertical
            g.onTouchMove(touch(100, 60), 1)  // subsequent moves ignored
            expect(g.isSwiping(1)).toBe(false)
        })

        it('horizontal drag updates swipingOffset', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(2), ref(2)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(50, 5), 1)  // absDx > absDy → horizontal
            expect(g.isSwiping(1)).toBe(true)
            expect(g.getSwipeTransform(1)).toContain('translateX(50px)')
        })
    })

    describe('threshold boundary', () => {
        it('offset below SWIPE_THRESHOLD does NOT snap', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(SWIPE_THRESHOLD - 1, 0), 1)
            g.onTouchEnd(touch(SWIPE_THRESHOLD - 1, 0), 1)
            expect(g.getSwipeTransform(1)).toBe('translateX(0)')
        })

        it('offset at SWIPE_THRESHOLD snaps to rightSnap (slotCount × SLOT_WIDTH)', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(SWIPE_THRESHOLD, 0), 1)
            g.onTouchEnd(touch(SWIPE_THRESHOLD, 0), 1)
            expect(g.getSwipeTransform(1)).toBe(`translateX(${2 * SLOT_WIDTH}px)`)
        })

        it('negative offset at threshold snaps to leftSnap', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(2), ref(0)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(-SWIPE_THRESHOLD, 0), 1)
            g.onTouchEnd(touch(-SWIPE_THRESHOLD, 0), 1)
            expect(g.getSwipeTransform(1)).toBe(`translateX(${-2 * SLOT_WIDTH}px)`)
        })
    })

    describe('rubber-band cap', () => {
        it('translateX past rightSnap is dampened (not a 1:1 mapping)', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(1)))  // 1 slot → snap at 64
            g.onTouchStart(touch(0, 0), 1)
            // Drag finger far beyond the button area (500 px)
            g.onTouchMove(touch(500, 0), 1)
            const transform = g.getSwipeTransform(1)
            const match = transform.match(/translateX\(([-.\d]+)px\)/)
            expect(match).not.toBeNull()
            const displayed = Number(match![1])
            // Finger is 500, rightSnap is 64, dampening = 0.3:
            // display = 64 + (500 - 64) * 0.3 = 64 + 130.8 = 194.8
            expect(displayed).toBeLessThan(500)
            expect(displayed).toBeGreaterThan(SLOT_WIDTH)
            // 0.3 of what is beyond the one slot
            expect(displayed).toBeCloseTo(64 + (500 - 64) * 0.3, 5)
        })

        it('translateX past leftSnap is dampened symmetrically', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(1), ref(0)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(-500, 0), 1)
            const transform = g.getSwipeTransform(1)
            const displayed = Number(transform.match(/translateX\(([-.\d]+)px\)/)![1])
            expect(displayed).toBeGreaterThan(-500)
            expect(displayed).toBeLessThan(-SLOT_WIDTH)
            expect(displayed).toBeCloseTo(-64 - (500 - 64) * 0.3, 5)
        })
    })

    describe('full-swipe ARMED_RATIO', () => {
        it('right-swipe past ARMED_RATIO × viewport fires onFullSwipe with "right"', () => {
            const onFullSwipe = vi.fn()
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(1), onFullSwipe))
            const armedDistance = VIEWPORT * ARMED_RATIO
            g.onTouchStart(touch(0, 0), 42)
            g.onTouchMove(touch(armedDistance + 10, 0), 42)
            g.onTouchEnd(touch(armedDistance + 10, 0), 42)
            expect(onFullSwipe).toHaveBeenCalledWith(42, 'right')
            expect(g.getSwipeTransform(42)).toBe('translateX(0)')  // no snap, executed
        })

        it('left-swipe past ARMED_RATIO fires onFullSwipe with "left"', () => {
            const onFullSwipe = vi.fn()
            const g = inScope(() => useSwipeGesture(ref(true), ref(1), ref(0), onFullSwipe))
            const armedDistance = VIEWPORT * ARMED_RATIO
            g.onTouchStart(touch(0, 0), 7)
            g.onTouchMove(touch(-armedDistance - 10, 0), 7)
            g.onTouchEnd(touch(-armedDistance - 10, 0), 7)
            expect(onFullSwipe).toHaveBeenCalledWith(7, 'left')
        })

        it('does NOT fire full-swipe below ARMED_RATIO', () => {
            const onFullSwipe = vi.fn()
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2), onFullSwipe))
            const almost = VIEWPORT * ARMED_RATIO - 10
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(almost, 0), 1)
            g.onTouchEnd(touch(almost, 0), 1)
            expect(onFullSwipe).not.toHaveBeenCalled()
        })
    })

    // An interrupted touch (incoming call, OS gesture, pull-to-refresh) fires
    // touchcancel instead of touchend - without a handler for it, the row's drag
    // state (activeStates + swipingId/swipingOffset) never clears and the row is
    // left visually stuck mid-swipe.
    describe('touchcancel', () => {
        it('resets the row to closed instead of leaving it stuck mid-swipe', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(30, 0), 1)
            expect(g.isSwiping(1)).toBe(true)

            g.onTouchCancel(touch(30, 0), 1)

            expect(g.isSwiping(1)).toBe(false)
            expect(g.getSwipeTransform(1)).toBe('translateX(0)')
        })

        it('does NOT fire onFullSwipe even if cancelled past the armed threshold', () => {
            const onFullSwipe = vi.fn()
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(1), onFullSwipe))
            const armedDistance = VIEWPORT * ARMED_RATIO
            g.onTouchStart(touch(0, 0), 42)
            g.onTouchMove(touch(armedDistance + 10, 0), 42)

            g.onTouchCancel(touch(armedDistance + 10, 0), 42)

            expect(onFullSwipe).not.toHaveBeenCalled()
        })

        it('clears activeStates so a fresh touchstart on the same id starts clean', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(30, 0), 1)
            g.onTouchCancel(touch(30, 0), 1)

            g.onTouchStart(touch(500, 500), 1)
            g.onTouchMove(touch(530, 500), 1)
            // offset should be measured from the NEW startX (500), not stale state
            expect(g.getSwipeTransform(1)).toBe('translateX(30px)')
        })
    })

    describe('document touchstart listener install/remove', () => {
        const documentSpies: {mockRestore: () => void}[] = []
        afterEach(() => documentSpies.splice(0).forEach(spy => spy.mockRestore()))

        it('installs a touchstart listener when a snap is active', async () => {
            const addSpy = vi.spyOn(document, 'addEventListener')
            documentSpies.push(addSpy)
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(SWIPE_THRESHOLD, 0), 1)
            g.onTouchEnd(touch(SWIPE_THRESHOLD, 0), 1)
            await nextTick()
            const added = addSpy.mock.calls.filter(c => c[0] === 'touchstart')
            expect(added.length).toBeGreaterThanOrEqual(1)
        })

        it('removes the listener on scope dispose', async () => {
            const removeSpy = vi.spyOn(document, 'removeEventListener')
            documentSpies.push(removeSpy)
            const scope = effectScope()
            let g: ReturnType<typeof useSwipeGesture>
            scope.run(() => {
                g = useSwipeGesture(ref(true), ref(0), ref(2))
                g.onTouchStart(touch(0, 0), 1)
                g.onTouchMove(touch(SWIPE_THRESHOLD, 0), 1)
                g.onTouchEnd(touch(SWIPE_THRESHOLD, 0), 1)
            })
            await nextTick()
            scope.stop()
            const removed = removeSpy.mock.calls.filter(c => c[0] === 'touchstart')
            expect(removed.length).toBeGreaterThanOrEqual(1)
            // a tap elsewhere no longer reaches the disposed gesture: the row's state stays as it was
            document.body.dispatchEvent(new Event('touchstart', {bubbles: true}))
            expect(g!.getSwipeTransform(1)).toBe(`translateX(${2 * SLOT_WIDTH}px)`)
        })
    })

    describe('resetSwipe / resetAll', () => {
        it('resetSwipe(id) clears snap for that id', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2)))
            g.onTouchStart(touch(0, 0), 3)
            g.onTouchMove(touch(SWIPE_THRESHOLD, 0), 3)
            g.onTouchEnd(touch(SWIPE_THRESHOLD, 0), 3)
            expect(g.hasActiveSwipe(3)).toBe(true)
            g.resetSwipe(3)
            expect(g.hasActiveSwipe(3)).toBe(false)
        })

        it('resetAll clears everything', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(SWIPE_THRESHOLD, 0), 1)
            g.onTouchEnd(touch(SWIPE_THRESHOLD, 0), 1)
            g.resetAll()
            expect(g.hasActiveSwipe(1)).toBe(false)
            expect(g.isSwiping(1)).toBe(false)
        })
    })

    describe('getSwipeDirection', () => {
        it('reports "right" for positive offset during horizontal drag', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(50, 0), 1)
            expect(g.getSwipeDirection(1)).toBe('right')
        })

        it('reports "left" for negative offset', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(2), ref(0)))
            g.onTouchStart(touch(0, 0), 1)
            g.onTouchMove(touch(-50, 0), 1)
            expect(g.getSwipeDirection(1)).toBe('left')
        })

        it('returns null when not swiping the queried id', () => {
            const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2)))
            expect(g.getSwipeDirection(99)).toBeNull()
        })
    })
})

describe('useSwipeGesture on a snapped row, at the edges and on a tap', () => {
    let width: number
    beforeEach(() => {
        width = window.innerWidth
        Object.defineProperty(window, 'innerWidth', {configurable: true, value: VIEWPORT, writable: true})
    })
    afterEach(() => {
        Object.defineProperty(window, 'innerWidth', {configurable: true, value: width, writable: true})
        document.body.innerHTML = ''
    })

    type Gesture = ReturnType<typeof useSwipeGesture>
    const swipe = (g: Gesture, dx: number, dy = 0, id = 1) => {
        g.onTouchStart(touch(0, 0), id)
        g.onTouchMove(touch(dx, dy), id)
        g.onTouchEnd(touch(dx, dy), id)
    }
    /** row 1 snapped open to the right, at 128px */
    async function snapped(onFullSwipe?: (id: number, direction: 'left' | 'right') => void) {
        const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2), onFullSwipe))
        swipe(g, 100)
        await nextTick()
        expect(g.getSwipeTransform(1)).toBe('translateX(128px)')
        return g
    }
    const tap = (target: Element) => target.dispatchEvent(new Event('touchstart', {bubbles: true}))

    it('closes an open row on a tap outside its action buttons', async () => {
        const g = await snapped()
        const elsewhere = document.body.appendChild(document.createElement('div'))

        tap(elsewhere)

        expect(g.getSwipeTransform(1)).toBe('translateX(0)')
        expect(g.hasActiveSwipe(1)).toBe(false)
    })

    it('leaves the row open for a tap on an action button or on something inside one', async () => {
        const g = await snapped()
        const button = document.body.appendChild(document.createElement('button'))
        button.setAttribute('data-swipe-action', '')
        const icon = button.appendChild(document.createElement('i'))

        tap(button)
        tap(icon)

        expect(g.getSwipeTransform(1)).toBe('translateX(128px)')
    })

    it('measures a swipe on an open row from where the row is', async () => {
        const g = await snapped()

        g.onTouchStart(touch(0, 0), 1)
        g.onTouchMove(touch(-30, 0), 1)
        expect(g.getSwipeTransform(1)).toBe('translateX(98px)')
        g.onTouchEnd(touch(-30, 0), 1)
        expect(g.getSwipeTransform(1)).toBe('translateX(128px)')

        swipe(g, -100)
        expect(g.getSwipeTransform(1)).toBe('translateX(0)')
    })

    it('leaves an open row open after a vertical drag or a tap on it', async () => {
        const g = await snapped()

        swipe(g, 0, 80)
        expect(g.getSwipeTransform(1)).toBe('translateX(128px)')

        g.onTouchStart(touch(0, 0), 1)
        g.onTouchEnd(touch(0, 0), 1)
        expect(g.getSwipeTransform(1)).toBe('translateX(128px)')
    })

    it('does not move a row until the finger has gone 10px one way', () => {
        const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2)))
        g.onTouchStart(touch(0, 0), 1)

        g.onTouchMove(touch(9, 9), 1)
        expect(g.isSwiping(1)).toBe(false)

        g.onTouchMove(touch(10, 9), 1)
        expect(g.getSwipeTransform(1)).toBe('translateX(10px)')
    })

    it('says a row is expanded past its buttons, and armed from 55% of the screen', () => {
        const g = inScope(() => useSwipeGesture(ref(true), ref(0), ref(2)))
        g.onTouchStart(touch(0, 0), 1)

        g.onTouchMove(touch(128, 0), 1)
        expect([g.isExpanded(1), g.isArmed(1)]).toEqual([false, false])

        g.onTouchMove(touch(200, 0), 1)
        expect([g.isExpanded(1), g.isArmed(1)]).toEqual([true, false])

        g.onTouchMove(touch(550, 0), 1)
        expect([g.isExpanded(1), g.isArmed(1)]).toEqual([true, true])
        expect([g.isExpanded(2), g.isArmed(2)]).toEqual([false, false])

        g.onTouchMove(touch(100, 0), 1)
        expect([g.isExpanded(1), g.isArmed(1)]).toEqual([false, false])
    })

    it.each([['right', 2, 0, 700], ['left', 0, 2, -700]])('does nothing for a swipe %s when there is no action on that side', (_side, left, right, dx) => {
        const onFullSwipe = vi.fn()
        const g = inScope(() => useSwipeGesture(ref(true), ref(left as number), ref(right as number), onFullSwipe))

        swipe(g, dx as number)

        expect(onFullSwipe).not.toHaveBeenCalled()
        expect(g.getSwipeTransform(1)).toBe('translateX(0)')
        expect(g.hasActiveSwipe(1)).toBe(false)
    })
})
