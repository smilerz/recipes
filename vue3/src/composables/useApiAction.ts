/**
 * One write, as a screen needs it: it cannot be started twice over, it answers whether it worked (so the caller branches on `ok` instead of
 * catching), and a failure is reported with the error of its verb. It is not aborted when its owner goes away: a save still completes.
 */
import {reactive} from 'vue'
import {ResponseError} from '@/openapi'
import {ErrorMessageType, PreparedMessage, useMessageStore} from '@/stores/MessageStore'

/** `ignored`: nothing was sent, because the write before it is still under way */
export type ApiResult<T> = {ok: true, data: T} | {ok: false, error: unknown, ignored?: true}

export interface ApiActionOptions {
    verb: 'CREATE' | 'UPDATE' | 'DELETE'
    success?: PreparedMessage
}

export interface OptimisticChange {
    apply: () => unknown
    rollback: () => unknown
}

export interface ApiAction<P, T> {
    busy: boolean
    /** never rejects */
    run: (params: P) => Promise<ApiResult<T>>
    /** as `run`, with the change shown before the answer and undone when the write fails */
    optimistic: (change: OptimisticChange, params: P) => Promise<ApiResult<T>>
}

export function useApiAction<T, P = void>(write: (params: P) => Promise<T>, options: ApiActionOptions): ApiAction<P, T> {
    const messages = useMessageStore()
    const action = reactive({busy: false, run, optimistic}) as unknown as ApiAction<P, T>

    async function perform(params: P, change?: OptimisticChange): Promise<ApiResult<T>> {
        if (action.busy) return {ok: false, ignored: true, error: undefined}
        action.busy = true
        try {
            change?.apply()
            const data = await write(params)
            // the generated client rejects on an error answer; a plain fetch resolves with it
            if (data instanceof Response && !data.ok) throw new ResponseError(data)
            if (options.success) messages.addPreparedMessage(options.success)
            return {ok: true, data}
        } catch (error) {
            change?.rollback()
            messages.addError(ErrorMessageType[`${options.verb}_ERROR`], error)
            return {ok: false, error}
        } finally {
            action.busy = false
        }
    }

    function run(params: P) {
        return perform(params)
    }

    function optimistic(change: OptimisticChange, params: P) {
        return perform(params, change)
    }

    return action
}
