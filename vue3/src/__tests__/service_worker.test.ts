/**
 * The service worker's routes, offline fallback and background sync. Workbox is replaced by recorders, so what is checked is what the worker
 * asks of it. Regression coverage written after the code, not test-first.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

const {routes, queue, catchHandler} = vi.hoisted(() => ({
    routes: [] as Array<{match: any, strategy: any, method?: string}>,
    queue: {name: '', options: undefined as any, pushRequest: vi.fn(), replayRequests: vi.fn(), getAll: vi.fn()},
    catchHandler: {current: undefined as any},
}))

vi.mock('workbox-precaching', () => ({precacheAndRoute: vi.fn(), cleanupOutdatedCaches: vi.fn()}))
vi.mock('workbox-routing', () => ({
    registerRoute: (match: any, strategy: any, method?: string) => routes.push({match, strategy, method}),
    setCatchHandler: (handler: any) => catchHandler.current = handler,
}))
vi.mock('workbox-strategies', () => {
    const strategy = (kind: string) => class {
        kind = kind
        constructor(public options: any = {}) {}
    }
    return {CacheFirst: strategy('CacheFirst'), NetworkFirst: strategy('NetworkFirst'), NetworkOnly: strategy('NetworkOnly'), StaleWhileRevalidate: strategy('StaleWhileRevalidate')}
})
vi.mock('workbox-expiration', () => ({ExpirationPlugin: class {}}))
vi.mock('workbox-background-sync', () => ({
    Queue: class {
        constructor(name: string, options: any) {
            queue.name = name
            queue.options = options
            return queue as any
        }
    },
}))
vi.mock('workbox-core', () => ({clientsClaim: vi.fn()}))

const listeners: Record<string, (event: any) => void> = {}

beforeEach(async () => {
    routes.length = 0
    queue.pushRequest.mockReset().mockResolvedValue(undefined)
    queue.replayRequests.mockReset().mockResolvedValue(undefined)
    queue.getAll.mockReset().mockResolvedValue([])
    vi.stubGlobal('__WB_MANIFEST', [])
    vi.stubGlobal('skipWaiting', vi.fn())
    vi.stubGlobal('registration', {scope: 'http://localhost/'})
    vi.stubGlobal('addEventListener', (type: string, listener: (event: any) => void) => listeners[type] = listener)
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.resetModules()
    await import('@/service-worker')
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

/** the route the worker would answer a GET with: the first registered one that matches */
function routeFor(path: string, destination = '') {
    const url = new URL(path, 'http://localhost')
    return routes.find(({match, method}) => !method && (match instanceof RegExp ? match.test(url.href) : match({request: {destination}, url})))
}
const served = (path: string, destination = '') => {
    const route = routeFor(path, destination)
    return route && [route.strategy.kind, route.strategy.options.cacheName]
}

describe('service worker caching routes', () => {
    it.each([
        ['/media/soup.jpg', 'image', 'CacheFirst', 'images'],
        ['/static/app.js', 'script', 'NetworkFirst', 'assets'],
        ['/static/app.css', 'style', 'NetworkFirst', 'assets'],
        ['/jsreverse.json', '', 'StaleWhileRevalidate', 'assets'],
        ['/jsi18n/', '', 'StaleWhileRevalidate', 'assets'],
        ['/api/recipe/5/', '', 'NetworkFirst', 'api-recipe'],
        ['/api/food/', '', 'NetworkFirst', 'api'],
    ])('answers %s (%s) with %s from the %s cache', (path, destination, kind, cache) => {
        expect(served(path, destination)).toEqual([kind, cache])
    })
})

describe('service worker offline shopping changes', () => {
    const patchRoute = () => routes.filter(r => r.method === 'PATCH')

    it('sends a change to a shopping entry to the network only, and queues it when that fails', async () => {
        expect(patchRoute()).toHaveLength(1)
        const {match, strategy} = patchRoute()[0]!
        expect(strategy.kind).toBe('NetworkOnly')
        expect(match.test('http://localhost/api/shopping-list-entry/12/')).toBe(true)
        expect(match.test('http://localhost/api/food/12/')).toBe(false)

        const request = new Request('http://localhost/api/shopping-list-entry/12/', {method: 'PATCH'})
        await strategy.options.plugins[0].fetchDidFail({request})

        expect(queue.pushRequest.mock.calls).toEqual([[{request}]])
        expect([queue.name, queue.options]).toEqual(['shopping-sync-queue', {maxRetentionTime: 7 * 24 * 60}])
    })

    const send = async (type: string) => {
        const postMessage = vi.fn()
        listeners.message!({data: {type}, ports: [{postMessage}]})
        await new Promise(resolve => setTimeout(resolve))
        return postMessage.mock.calls
    }

    it('replays the queue when asked, and answers that it did', async () => {
        expect(await send('BGSYNC_REPLAY_REQUESTS')).toEqual([['REPLAY_SUCCESS SW']])
        expect(queue.replayRequests).toHaveBeenCalledTimes(1)
    })

    it('answers that a replay failed', async () => {
        queue.replayRequests.mockRejectedValue(new Error('offline'))

        expect(await send('BGSYNC_REPLAY_REQUESTS')).toEqual([['REPLAY_FAILURE']])
    })

    it('answers how many changes wait', async () => {
        queue.getAll.mockResolvedValue([{}, {}, {}])

        expect(await send('BGSYNC_COUNT_QUEUE')).toEqual([[3]])
        expect(queue.replayRequests).not.toHaveBeenCalled()
    })

    it.each(['BGSYNC_REPLAY_REQUESTS', 'BGSYNC_COUNT_QUEUE'])('does not fail on %s sent without a port to answer on', async (type) => {
        const unhandled = vi.fn()
        process.on('unhandledRejection', unhandled)

        listeners.message!({data: {type}, ports: []})
        await new Promise(resolve => setTimeout(resolve))
        await new Promise(resolve => setTimeout(resolve))
        process.off('unhandledRejection', unhandled)

        expect(unhandled).not.toHaveBeenCalled()
    })

    it('does nothing for another message', async () => {
        expect(await send('SOMETHING_ELSE')).toEqual([])
        expect(queue.replayRequests).not.toHaveBeenCalled()
        expect(queue.getAll).not.toHaveBeenCalled()
    })
})

describe('service worker fallback when nothing can answer', () => {
    const stubCaches = (stored: Response | undefined) => {
        const match = vi.fn().mockResolvedValue(stored)
        const open = vi.fn().mockResolvedValue({match})
        vi.stubGlobal('caches', {open})
        return {open, match}
    }

    it('gives a page navigation the stored offline page', async () => {
        const page = new Response('offline')
        const {open, match} = stubCaches(page)

        expect(await catchHandler.current({request: {destination: 'document'}})).toBe(page)
        expect(open.mock.calls).toEqual([['offline-html']])
        expect(match.mock.calls).toEqual([['/offline/']])
    })

    it.each(['document', 'image'])('writes nothing to the console for a failed %s request', async (destination) => {
        stubCaches(new Response('offline'))

        await catchHandler.current({request: {destination}})

        expect(console.log).not.toHaveBeenCalled()
    })

    it('gives a network error when no offline page was stored', async () => {
        stubCaches(undefined)

        expect((await catchHandler.current({request: {destination: 'document'}})).type).toBe('error')
    })

    it('gives a network error, not the offline page, for anything else', async () => {
        const {open} = stubCaches(new Response('offline'))

        expect((await catchHandler.current({request: {destination: 'image'}})).type).toBe('error')
        expect(open).not.toHaveBeenCalled()
    })
})
