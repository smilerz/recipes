import {describe, expect, it, vi} from 'vitest'
import {keep, ownPreferencePath} from './smoke/restore'

const answering = (...responses: Array<{status: number, body: any}>) => {
    const request = vi.fn()
    responses.forEach(response => request.mockResolvedValueOnce(response))
    return request
}

describe('smoke test restore', () => {
    it('writes back the values read before the test, only for the fields named', async () => {
        const request = answering({status: 200, body: {theme: 'SLATE', use_fractions: false, comments: true}}, {status: 200, body: {}})

        const restore = await keep(request, '/api/user-preference/7/', ['theme', 'use_fractions'])
        expect(request.mock.calls).toEqual([['/api/user-preference/7/', undefined]])
        await restore()

        expect(request.mock.calls[1]).toEqual(['/api/user-preference/7/', {method: 'PATCH', body: JSON.stringify({theme: 'SLATE', use_fractions: false})}])
    })

    it('stops before the test when the values cannot be read', async () => {
        await expect(keep(answering({status: 403, body: {}}), '/api/food/1/', ['name'])).rejects.toThrow('GET /api/food/1/ answered 403')
    })

    it('stops before the test when a named field is not in the answer', async () => {
        await expect(keep(answering({status: 200, body: {name: 'x'}}), '/api/food/1/', ['name', 'nmae'])).rejects.toThrow('GET /api/food/1/ has no field nmae')
    })

    it('says so when the values could not be written back', async () => {
        const restore = await keep(answering({status: 200, body: {name: 'x'}}, {status: 500, body: null}), '/api/food/1/', ['name'])

        await expect(restore()).rejects.toThrow('PATCH /api/food/1/ answered 500')
    })

    it.each(['user-preference', 'search-preference'] as const)('takes the id of the %s of the signed-in user from the list', async (collection) => {
        const request = answering({status: 200, body: [{user: {id: 41}}]})

        expect(await ownPreferencePath(request, collection)).toBe(`/api/${collection}/41/`)
        expect(request.mock.calls).toEqual([[`/api/${collection}/`, undefined]])
    })
})
