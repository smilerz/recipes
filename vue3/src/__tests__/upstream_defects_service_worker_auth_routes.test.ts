import {beforeEach, describe, expect, it, vi} from 'vitest'

// The service worker is not importable as a unit, so its workbox calls are captured and the registered document matcher is exercised directly.
const routes: Array<{match: any, strategy: any}> = []
vi.mock('workbox-precaching', () => ({precacheAndRoute: vi.fn(), cleanupOutdatedCaches: vi.fn()}))
vi.mock('workbox-routing', () => ({registerRoute: (match: any, strategy: any) => routes.push({match, strategy}), setCatchHandler: vi.fn()}))
vi.mock('workbox-strategies', () => {
    const S = class {}
    return {CacheFirst: S, NetworkFirst: S, NetworkOnly: S, StaleWhileRevalidate: S}
})
vi.mock('workbox-expiration', () => ({ExpirationPlugin: class {}}))
vi.mock('workbox-background-sync', () => ({BackgroundSyncPlugin: class {}, Queue: class { getAll() { return Promise.resolve([]) } }}))
vi.mock('workbox-core', () => ({clientsClaim: vi.fn()}))

describe('service worker document route', () => {
    beforeEach(async () => {
        routes.length = 0
        const sw: any = globalThis
        sw.__WB_MANIFEST = []
        sw.skipWaiting = vi.fn()
        sw.registration = {scope: 'http://localhost/'}
        sw.addEventListener = vi.fn()
        vi.resetModules()
        await import('@/service-worker')
    })

    function matches(path: string) {
        const url = new URL(path, 'http://localhost')
        // the route that takes a navigation to a page is the function matcher that accepts destination 'document' and rejects 'image'
        const documentRoute = routes.find(r => typeof r.match === 'function' && r.match({request: {destination: 'document'}, url: new URL('/recipe/5', 'http://localhost')}) && !r.match({request: {destination: 'image'}, url}))!
        return !!documentRoute.match({request: {destination: 'document'}, url, sameOrigin: true})
    }

    it('leaves the pages Django serves for login (accounts/, account/, _allauth/) to the network', () => {
        expect(matches('/accounts/login/')).toBe(false)
        expect(matches('/accounts/github/login/callback/')).toBe(false)
        expect(matches('/account/email/')).toBe(false)
        expect(matches('/_allauth/browser/v1/auth/session')).toBe(false)
    })

    it('still handles an ordinary page document', () => {
        expect(matches('/recipe/5')).toBe(true)
    })
})
