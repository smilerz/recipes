// @vitest-environment node
/**
 * The link tokens behind the calendar feed and the bookmarklet: one token per purpose, found by its scope. A link carries its
 * token in the URL, so the token is shown as it is and replaced by rotating, never edited.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {apiMock, resetApiMock} from '../api-mock'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

import {useLinkToken} from '@/composables/useLinkToken'

const DAY = 24 * 60 * 60 * 1000
const inDays = (n: number) => new Date(Date.now() + n * DAY)

function token(id: number, scope: string, over: Record<string, any> = {}) {
    return {id, scope, token: `tda_${id}`, created: new Date(Date.now() - 10 * DAY), expires: inDays(900), ...over}
}

describe('useLinkToken', () => {
    beforeEach(() => resetApiMock())
    afterEach(() => vi.useRealTimers())

    it('loads the token of its own scope', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([token(1, 'bookmarklet'), token(2, 'mealplan'), token(3, 'read write app')])
        const link = useLinkToken('mealplan')

        await link.load()

        expect(link.token.value).toBe('tda_2')
        expect(apiMock.apiAccessTokenCreate).not.toHaveBeenCalled()
    })

    it('uses the newest when there are two (an old one kept working through a grace period)', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([
            token(5, 'mealplan', {created: new Date(Date.now() - 1 * DAY)}),
            token(4, 'mealplan', {created: new Date(Date.now() - 9 * DAY), expires: inDays(3)}),
        ])
        const link = useLinkToken('mealplan')

        await link.load()

        expect(link.token.value).toBe('tda_5')
    })

    it('ignores a token that has expired', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([token(6, 'mealplan', {expires: new Date(Date.now() - 1000)})])
        apiMock.apiAccessTokenCreate.mockResolvedValue(token(7, 'mealplan'))
        const link = useLinkToken('mealplan')

        await link.load()

        expect(link.token.value).toBe('tda_7')
    })

    it('creates one that lasts five years when it has none, not the hundred it used to', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([])
        apiMock.apiAccessTokenCreate.mockResolvedValue(token(8, 'bookmarklet'))
        const link = useLinkToken('bookmarklet')

        await link.load()

        const {accessToken} = apiMock.apiAccessTokenCreate.mock.calls[0][0]
        expect(accessToken.scope).toBe('bookmarklet')
        const years = (accessToken.expires.getTime() - Date.now()) / (365 * DAY)
        expect(years).toBeGreaterThan(4.9)
        expect(years).toBeLessThan(5.1)
        expect(link.token.value).toBe('tda_8')
    })

    it('shows when the token was created and when it expires', async () => {
        const created = new Date('2026-05-01T10:00:00Z')
        const expires = new Date('2031-05-01T10:00:00Z')
        apiMock.apiAccessTokenList.mockResolvedValue([
            token(30, 'mealplan', {created: new Date('2025-02-02T10:00:00Z'), expires}),
            token(9, 'mealplan', {created, expires}),
            token(31, 'bookmarklet'),
        ])
        const link = useLinkToken('mealplan')

        await link.load()

        expect(link.created.value).toEqual(created)
        expect(link.expires.value).toEqual(expires)

        // after a rotation they are those of the new token
        const next = token(32, 'mealplan', {created: new Date('2026-09-09T10:00:00Z'), expires: new Date('2031-09-09T10:00:00Z')})
        apiMock.apiAccessTokenRotateCreate.mockResolvedValue(next)
        await link.rotate(0)
        expect([link.created.value, link.expires.value]).toEqual([next.created, next.expires])
    })

    it.each([
        ['loading', (link: ReturnType<typeof useLinkToken>) => link.load(), 'apiAccessTokenList' as const, [token(33, 'mealplan')]],
        ['rotating', (link: ReturnType<typeof useLinkToken>) => link.rotate(1), 'apiAccessTokenRotateCreate' as const, token(34, 'mealplan')],
    ])('is loading while %s, and no longer afterwards', async (_name, act, method, answer) => {
        let finish: () => void = () => {}
        apiMock[method].mockReturnValue(new Promise(resolve => finish = () => resolve(answer)))
        const link = useLinkToken('mealplan')
        expect(link.loading.value).toBe(false)

        const running = act(link)
        expect(link.loading.value).toBe(true)
        finish()
        await running

        expect(link.loading.value).toBe(false)
    })

    it('stops loading when the look-up fails, and asks again the next time', async () => {
        apiMock.apiAccessTokenList.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([token(35, 'mealplan')])
        const link = useLinkToken('mealplan')

        await expect(link.load()).rejects.toThrow('offline')

        expect(link.loading.value).toBe(false)
        expect(link.token.value).toBe('')
        expect(apiMock.apiAccessTokenCreate).not.toHaveBeenCalled()

        await link.load()
        expect(link.token.value).toBe('tda_35')
    })

    it('rotating replaces the token and tells the server how long the old one keeps working', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([token(10, 'mealplan')])
        apiMock.apiAccessTokenRotateCreate.mockResolvedValue(token(11, 'mealplan'))
        const link = useLinkToken('mealplan')
        await link.load()

        await link.rotate(3)

        expect(apiMock.apiAccessTokenRotateCreate).toHaveBeenCalledWith({id: 10, accessTokenRotate: {graceDays: 3}})
        expect(link.token.value).toBe('tda_11')
    })

    it('keeps the current token when the replacement fails', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([token(12, 'mealplan')])
        apiMock.apiAccessTokenRotateCreate.mockRejectedValue(new Error('nope'))
        const link = useLinkToken('mealplan')
        await link.load()

        await expect(link.rotate(0)).rejects.toThrow('nope')

        expect(link.token.value).toBe('tda_12')
    })
})

describe('useLinkToken, loaded by two places at once', () => {
    beforeEach(() => resetApiMock())

    it('creates one token, not two', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([])
        apiMock.apiAccessTokenCreate.mockResolvedValue(token(20, 'mealplan'))
        const first = useLinkToken('mealplan')
        const second = useLinkToken('mealplan')

        await Promise.all([first.load(), second.load()])

        expect(apiMock.apiAccessTokenCreate).toHaveBeenCalledTimes(1)
        expect(second.token.value).toBe('tda_20')
    })
})
