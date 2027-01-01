/**
 * useApiRequest is one read: loading and error state, latest-wins, abort, retry and one toast. The requests are deferred promises, so each test
 * decides what is answered and in which order.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {effectScope} from 'vue'
import {useApiRequest} from '@/composables/useApiRequest'
import {ErrorMessageType} from '@/stores/MessageStore'

const addError = vi.fn()
vi.mock('@/stores/MessageStore', async importOriginal => ({
    ...await importOriginal<typeof import('@/stores/MessageStore')>(),
    useMessageStore: () => ({addError}),
}))

function deferred<T = string>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
    })
    return {promise, resolve, reject}
}

/** the request under test, whose every call gets an answer of its own, given by the test */
function setup(options: Parameters<typeof useApiRequest>[1] = {}) {
    const calls: {signal: AbortSignal, params: number, answer: ReturnType<typeof deferred<string>>}[] = []
    const scope = effectScope()
    const request = scope.run(() => useApiRequest((signal, params: number) => {
        const answer = deferred<string>()
        calls.push({signal, params, answer})
        return answer.promise
    }, options))!
    return {request, calls, scope}
}

const serverError = {response: {status: 500}}

describe('useApiRequest', () => {
    beforeEach(() => addError.mockClear())

    it('is idle, then loading, then ready with the answer', async () => {
        const {request, calls} = setup()
        expect(request.state).toBe('idle')
        const done = request.run(1)
        expect(request.state).toBe('loading')
        calls[0]!.answer.resolve('one')
        await done
        expect(request.state).toBe('ready')
        expect(request.data).toBe('one')
    })

    it('ignores an older answer that comes after a newer one', async () => {
        const {request, calls} = setup()
        const first = request.run(1)
        const second = request.run(2)
        calls[1]!.answer.resolve('two')
        await second
        calls[0]!.answer.resolve('one')
        await first
        expect(request.data).toBe('two')
        expect(request.state).toBe('ready')
    })

    it('stays loading when an older request fails, and does not report it', async () => {
        const {request, calls} = setup()
        const first = request.run(1)
        request.run(2)
        calls[0]!.answer.reject(serverError)
        await first
        expect(request.state).toBe('loading')
        expect(addError).not.toHaveBeenCalled()
    })

    it('reports a failure once, keeps the data of before, and leaves loading', async () => {
        const {request, calls} = setup()
        const first = request.run(1)
        calls[0]!.answer.resolve('one')
        await first
        const second = request.run(2)
        calls[1]!.answer.reject(serverError)
        await second
        expect(request.state).toBe('error')
        expect(request.error).toStrictEqual(serverError)
        expect(request.data).toBe('one')
        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, serverError]])
    })

    it('drops the data of before on a failure when asked to, as for a single record', async () => {
        const {request, calls} = setup({keep: 'clear'})
        const first = request.run(1)
        calls[0]!.answer.resolve('one')
        await first
        const second = request.run(2)
        calls[1]!.answer.reject(serverError)
        await second
        expect(request.state).toBe('error')
        expect(request.data).toBeUndefined()
    })

    it('forgets the error when it is run again', async () => {
        const {request, calls} = setup()
        const first = request.run(1)
        calls[0]!.answer.reject(serverError)
        await first
        expect(request.error).toBeDefined()
        request.run(1)
        expect(request.error).toBeUndefined()
        expect(request.state).toBe('loading')
    })

    it('does not toast a 404, but is in error', async () => {
        const {request, calls} = setup()
        const done = request.run(1)
        calls[0]!.answer.reject({response: {status: 404}})
        await done
        expect(request.state).toBe('error')
        expect(addError).not.toHaveBeenCalled()
    })

    it('takes an abort from elsewhere as no failure, and leaves loading', async () => {
        const {request, calls} = setup()
        const done = request.run(1)
        expect(request.state).toBe('loading')
        calls[0]!.answer.reject(new DOMException('aborted', 'AbortError'))
        await done
        expect(request.state).toBe('idle')
        expect(request.error).toBeUndefined()
        expect(addError).not.toHaveBeenCalled()
    })

    it('can be told which message to show, or none', async () => {
        const other = setup({onError: 'UPDATE_ERROR'})
        const first = other.request.run(1)
        other.calls[0]!.answer.reject(serverError)
        await first
        expect(addError.mock.calls).toEqual([['UPDATE_ERROR', serverError]])

        addError.mockClear()
        const silent = setup({onError: false})
        const second = silent.request.run(1)
        silent.calls[0]!.answer.reject(serverError)
        await second
        expect(addError).not.toHaveBeenCalled()
        expect(silent.request.state).toBe('error')
    })

    it('retries with the arguments of the last run, and does nothing before a run', async () => {
        const {request, calls} = setup()
        await request.retry()
        expect(calls).toHaveLength(0)
        request.run(1)
        request.run(2)
        request.retry()
        expect(calls.map(c => c.params)).toEqual([1, 2, 2])
    })

    it('aborts the request before it on a new run', () => {
        const {request, calls} = setup()
        request.run(1)
        expect(calls[0]!.signal.aborted).toBe(false)
        request.run(2)
        expect(calls[0]!.signal.aborted).toBe(true)
        expect(calls[1]!.signal.aborted).toBe(false)
    })

    it('goes back to what it had on abort(), and ignores the answer', async () => {
        const {request, calls} = setup()
        const first = request.run(1)
        request.abort()
        expect(calls[0]!.signal.aborted).toBe(true)
        expect(request.state).toBe('idle')
        calls[0]!.answer.resolve('late')
        await first
        expect(request.data).toBeUndefined()

        const second = request.run(2)
        calls[1]!.answer.resolve('two')
        await second
        request.run(3)
        request.abort()
        expect(request.state).toBe('ready')
        expect(request.data).toBe('two')
    })

    it('aborts when its owner goes away, and says nothing of the failure that follows', async () => {
        const {request, calls, scope} = setup()
        const done = request.run(1)
        scope.stop()
        expect(calls[0]!.signal.aborted).toBe(true)
        calls[0]!.answer.reject(serverError)
        await done
        expect(addError).not.toHaveBeenCalled()
    })

    it('says it was cancelled when abort() leaves nothing to show, until it is run again', async () => {
        const {request, calls} = setup()
        expect(request.cancelled).toBe(false)
        request.run(1)
        request.abort()
        expect(request.cancelled).toBe(true)
        const again = request.retry()
        expect(request.cancelled).toBe(false)
        calls[1]!.answer.resolve('one')
        await again
        request.run(2)
        request.abort()
        expect(request.cancelled).toBe(false)
    })

    it('says so too for an abort from elsewhere', async () => {
        const {request, calls} = setup()
        const done = request.run(1)
        calls[0]!.answer.reject(new DOMException('aborted', 'AbortError'))
        await done
        expect(request.cancelled).toBe(true)
    })

    it('goes back to the earlier failure when a retry of it is aborted', async () => {
        const {request, calls} = setup()
        const first = request.run(1)
        calls[0]!.answer.reject(serverError)
        await first
        request.retry()
        request.abort()
        expect(request.state).toBe('error')
        expect(request.error).toStrictEqual(serverError)
        expect(request.cancelled).toBe(false)
    })

    it('sends nothing once its owner is gone', async () => {
        const {request, calls, scope} = setup()
        request.run(1)
        scope.stop()
        await request.run(2)
        await request.retry()
        expect(calls).toHaveLength(1)
        expect(request.state).not.toBe('loading')
    })

    it('takes a request that throws at once as a failed one', async () => {
        const scope = effectScope()
        const request = scope.run(() => useApiRequest(() => {
            throw new Error('no arguments')
        }))!
        await request.run()
        expect(request.state).toBe('error')
    })
})
