import type {Router} from 'vue-router'

const RELOADED_KEY = 'chunk_reload_attempted'

// what the browsers say when a lazy page's script is gone (a new version was deployed while the tab stayed open)
const MISSING_CHUNK = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i

export function isMissingChunkError(error: unknown): boolean {
    return MISSING_CHUNK.test(String((error as any)?.message ?? error ?? ''))
}

/**
 * After a new version is deployed, an open tab asks for page scripts that no longer exist. Reload once to get the new version;
 * a second failure in the same stretch of browsing is left alone, so a chunk that is really gone cannot cause a reload loop.
 */
export function setupChunkReloadRecovery(router: Router) {
    function reloadOnce(go: () => void) {
        if (sessionStorage.getItem(RELOADED_KEY)) return
        sessionStorage.setItem(RELOADED_KEY, '1')
        go()
    }

    router.onError((error, to) => {
        if (isMissingChunkError(error)) reloadOnce(() => window.location.assign(to?.fullPath ?? window.location.href))
    })

    // a page that loaded fine means the reload worked, so the next deploy can be recovered from again
    router.afterEach(() => sessionStorage.removeItem(RELOADED_KEY))

    window.addEventListener('vite:preloadError', () => reloadOnce(() => window.location.reload()))
}
