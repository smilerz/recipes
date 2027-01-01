import {describe, expect, it} from 'vitest'
import {FetchError, ResponseError} from '@/openapi/runtime'
import {apiErrorBody, apiErrorInfo} from '@/utils/apiError'

const responseError = (status: number, body: string) => new ResponseError(new Response(body, {status}), 'Response returned an error code')

describe('apiErrorInfo', () => {
    it('gives the status of an error answer', () => {
        expect(apiErrorInfo(responseError(400, '{}'))).toEqual({status: 400, offline: false, aborted: false, message: 'Response returned an error code'})
    })

    it('reads the status off any error that carries the response', () => {
        expect(apiErrorInfo({response: {status: 403}}).status).toBe(403)
    })

    it('says offline when no answer came, as the generated client and as fetch itself report it', () => {
        const noNetwork = new TypeError('Failed to fetch')
        expect(apiErrorInfo(new FetchError(noNetwork, 'The request failed'))).toMatchObject({offline: true, aborted: false, status: undefined})
        expect(apiErrorInfo(noNetwork)).toMatchObject({offline: true, aborted: false})
        expect(apiErrorInfo(new TypeError('NetworkError when attempting to fetch resource.')).offline).toBe(true)
        expect(apiErrorInfo(new TypeError('Load failed')).offline).toBe(true)
    })

    it('does not call a programming error offline', () => {
        expect(apiErrorInfo(new TypeError('x is not a function')).offline).toBe(false)
    })

    it('says aborted, also when the generated client wrapped the abort, and does not call that offline', () => {
        const abort = new DOMException('The operation was aborted.', 'AbortError')
        expect(apiErrorInfo(abort)).toMatchObject({aborted: true, offline: false})
        expect(apiErrorInfo(new FetchError(abort, 'The request failed'))).toMatchObject({aborted: true, offline: false})
    })

    it('never throws, whatever was rejected with', () => {
        for (const thrown of [undefined, null, 'no', 7, {}]) {
            expect(apiErrorInfo(thrown)).toMatchObject({status: undefined, offline: false, aborted: false})
        }
        expect(apiErrorInfo('no').message).toBe('no')
    })
})

describe('apiErrorBody', () => {
    it('gives the JSON body of an error answer, and leaves it to be read again', async () => {
        const error = responseError(400, '{"name": ["required"]}')
        expect(await apiErrorBody(error)).toEqual({name: ['required']})
        expect(await error.response.json()).toEqual({name: ['required']})
    })

    it('gives nothing for a body that is not JSON', async () => {
        expect(await apiErrorBody(responseError(502, '<html>bad gateway</html>'))).toBeUndefined()
    })

    it('gives nothing when there was no answer', async () => {
        expect(await apiErrorBody(new TypeError('Failed to fetch'))).toBeUndefined()
        expect(await apiErrorBody(undefined)).toBeUndefined()
    })
})
