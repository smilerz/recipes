/**
 * useApiAction is one write: a busy guard, an answer the caller can branch on, the error of its verb, and for an optimistic change one rollback.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {useApiAction} from '@/composables/useApiAction'
import {ErrorMessageType, PreparedMessage} from '@/stores/MessageStore'
import {ResponseError} from '@/openapi'

const addError = vi.fn()
const addPreparedMessage = vi.fn()
vi.mock('@/stores/MessageStore', async importOriginal => ({
    ...await importOriginal<typeof import('@/stores/MessageStore')>(),
    useMessageStore: () => ({addError, addPreparedMessage}),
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

describe('useApiAction', () => {
    beforeEach(() => {
        addError.mockClear()
        addPreparedMessage.mockClear()
    })

    it('answers ok with the data, is busy while it runs, and says so when asked to', async () => {
        const answer = deferred()
        const write = vi.fn((_: number) => answer.promise)
        const action = useApiAction(write, {verb: 'UPDATE', success: PreparedMessage.UPDATE_SUCCESS})
        expect(action.busy).toBe(false)
        const done = action.run(7)
        expect(action.busy).toBe(true)
        expect(write).toHaveBeenCalledWith(7)
        answer.resolve('saved')
        expect(await done).toEqual({ok: true, data: 'saved'})
        expect(action.busy).toBe(false)
        expect(addPreparedMessage.mock.calls).toEqual([[PreparedMessage.UPDATE_SUCCESS]])
        expect(addError).not.toHaveBeenCalled()
    })

    it('says nothing on success unless asked to', async () => {
        const action = useApiAction(async () => 'x', {verb: 'CREATE'})
        expect((await action.run()).ok).toBe(true)
        expect(addPreparedMessage).not.toHaveBeenCalled()
    })

    it.each([
        ['CREATE', ErrorMessageType.CREATE_ERROR],
        ['UPDATE', ErrorMessageType.UPDATE_ERROR],
        ['DELETE', ErrorMessageType.DELETE_ERROR],
    ] as const)('answers not ok on a failed %s, with the error of that verb, and never rejects', async (verb, message) => {
        const failure = new Error('no')
        const action = useApiAction(() => Promise.reject(failure), {verb, success: PreparedMessage.UPDATE_SUCCESS})
        expect(await action.run()).toEqual({ok: false, error: failure})
        expect(action.busy).toBe(false)
        expect(addError.mock.calls).toEqual([[message, failure]])
        expect(addPreparedMessage).not.toHaveBeenCalled()
    })

    it('takes an error answer of a plain fetch as a failure', async () => {
        const response = new Response('{}', {status: 400})
        const action = useApiAction(async () => response, {verb: 'CREATE'})
        const result = await action.run()
        expect(result.ok).toBe(false)
        expect((result as any).error).toBeInstanceOf(ResponseError)
        expect((result as any).error.response).toBe(response)
        expect(addError).toHaveBeenCalledTimes(1)
    })

    it('ignores a second run while the first is under way', async () => {
        const answer = deferred()
        const write = vi.fn(() => answer.promise)
        const action = useApiAction(write, {verb: 'UPDATE'})
        const first = action.run()
        expect(await action.run()).toEqual({ok: false, ignored: true, error: undefined})
        expect(write).toHaveBeenCalledTimes(1)
        expect(action.busy).toBe(true)
        answer.resolve('x')
        await first
        await action.run()
        expect(write).toHaveBeenCalledTimes(2)
        expect(addError).not.toHaveBeenCalled()
    })

    it('applies an optimistic change at once and keeps it when the write succeeds', async () => {
        const list = ['a', 'b']
        const answer = deferred()
        const rollback = vi.fn()
        const action = useApiAction(() => answer.promise, {verb: 'DELETE'})
        const done = action.optimistic({apply: () => list.splice(0, 1), rollback})
        expect(list).toEqual(['b'])
        answer.resolve('gone')
        expect(await done).toEqual({ok: true, data: 'gone'})
        expect(rollback).not.toHaveBeenCalled()
    })

    it('rolls an optimistic change back once when the write fails', async () => {
        const list = ['a', 'b']
        const rollback = vi.fn(() => list.unshift('a'))
        const action = useApiAction(() => Promise.reject(new Error('no')), {verb: 'DELETE'})
        const result = await action.optimistic({apply: () => list.splice(0, 1), rollback})
        expect(result.ok).toBe(false)
        expect(list).toEqual(['a', 'b'])
        expect(rollback).toHaveBeenCalledTimes(1)
        expect(addError).toHaveBeenCalledTimes(1)
    })

    it('applies nothing when the run is ignored', async () => {
        const answer = deferred()
        const apply = vi.fn()
        const rollback = vi.fn()
        const action = useApiAction(() => answer.promise, {verb: 'DELETE'})
        const first = action.run()
        expect((await action.optimistic({apply, rollback})).ok).toBe(false)
        expect(apply).not.toHaveBeenCalled()
        expect(rollback).not.toHaveBeenCalled()
        answer.resolve('x')
        await first
    })
})
