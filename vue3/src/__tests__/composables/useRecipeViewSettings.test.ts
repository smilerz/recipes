// @vitest-environment node
/**
 * Regression coverage for useRecipeViewSettings.
 *
 * Code already ships — characterization tests locking in the singleton-
 * state contract (two refs shared across all call sites).
 */
import {describe, expect, it, beforeEach, afterEach, vi} from 'vitest'
import {useRecipeViewSettings} from '@/composables/useRecipeViewSettings'

describe('useRecipeViewSettings', () => {
    beforeEach(() => {
        // Reset module-scope refs between tests
        const {isOpen, isPinned} = useRecipeViewSettings()
        isOpen.value = false
        isPinned.value = false
    })

    it('exposes reactive isOpen and isPinned refs', () => {
        const s = useRecipeViewSettings()
        expect(s.isOpen.value).toBe(false)
        expect(s.isPinned.value).toBe(false)
    })

    it('shares state across calls (module-scope refs, singleton-style)', () => {
        const a = useRecipeViewSettings()
        const b = useRecipeViewSettings()
        a.isOpen.value = true
        expect(b.isOpen.value).toBe(true)
        b.isPinned.value = true
        expect(a.isPinned.value).toBe(true)
    })

    it('returns the same ref identities across calls', () => {
        const a = useRecipeViewSettings()
        const b = useRecipeViewSettings()
        expect(a.isOpen).toBe(b.isOpen)
        expect(a.isPinned).toBe(b.isPinned)
    })
})

describe('useRecipeViewSettings initial state and independence', () => {
    afterEach(() => vi.resetModules())

    // a fresh copy of the module: the refs above have been written to by then
    it('starts closed and unpinned', async () => {
        vi.resetModules()
        const fresh = await import('@/composables/useRecipeViewSettings')
        const {isRef} = await import('vue')
        const {isOpen, isPinned} = fresh.useRecipeViewSettings()
        expect([isRef(isOpen), isRef(isPinned)]).toEqual([true, true])
        expect([isOpen.value, isPinned.value]).toEqual([false, false])
    })

    it('opens and pins independently of each other', () => {
        const {isOpen, isPinned} = useRecipeViewSettings()
        isOpen.value = false
        isPinned.value = false

        isOpen.value = true
        expect([isOpen.value, isPinned.value]).toEqual([true, false])

        isOpen.value = false
        isPinned.value = true
        expect([isOpen.value, isPinned.value]).toEqual([false, true])
    })
})
