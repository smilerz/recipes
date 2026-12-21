import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

// RED because the util does not exist yet (the fork has no chunk-reload recovery): the fix adds
// setupChunkReloadRecovery(router) in vue3/src/utils/chunk_reload_utils.ts.
import {setupChunkReloadRecovery} from '@/utils/chunk_reload_utils'

function fakeRouter() {
    let onError: ((e: unknown, to: any) => void) | undefined
    return {
        beforeEach: vi.fn(),
        afterEach: vi.fn(),
        onError: vi.fn((cb) => { onError = cb }),
        fail: (e: unknown, path = '/recipe/5') => onError?.(e, {fullPath: path}),
    }
}

describe('lazy route chunk that no longer exists after a deploy', () => {
    const assign = vi.fn()
    const original = window.location

    beforeEach(() => {
        sessionStorage.clear()
        assign.mockReset()
        Object.defineProperty(window, 'location', {configurable: true, value: {...original, assign, reload: assign, href: 'http://localhost/'}})
    })
    afterEach(() => Object.defineProperty(window, 'location', {configurable: true, value: original}))

    it('reloads the page once when a route chunk fails to load, and not again for a second failure in the same session', () => {
        const router = fakeRouter()
        setupChunkReloadRecovery(router as any)

        router.fail(new TypeError('Failed to fetch dynamically imported module: http://localhost/assets/RecipeView-abc.js'))
        expect(assign).toHaveBeenCalledTimes(1)

        router.fail(new TypeError('Failed to fetch dynamically imported module: http://localhost/assets/RecipeView-abc.js'))
        expect(assign).toHaveBeenCalledTimes(1)
    })

    it('does not reload for an error that is not a missing chunk', () => {
        const router = fakeRouter()
        setupChunkReloadRecovery(router as any)

        router.fail(new Error('Network Error'))
        expect(assign).not.toHaveBeenCalled()
    })

    it('reloads once on the vite:preloadError event', () => {
        setupChunkReloadRecovery(fakeRouter() as any)

        window.dispatchEvent(new Event('vite:preloadError'))
        window.dispatchEvent(new Event('vite:preloadError'))
        expect(assign).toHaveBeenCalledTimes(1)
    })
})
