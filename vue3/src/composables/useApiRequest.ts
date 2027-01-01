/**
 * One read, as a screen needs it: whether it is loading or has failed, only the newest call's answer counts, the call before it is aborted, and a
 * failure is reported once. What comes back is reactive, so a template reads `request.data` and `request.state` as they are.
 */
import {getCurrentScope, onScopeDispose, reactive} from 'vue'
import {useLatestRequest} from '@/composables/useLatestRequest'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'
import {apiErrorInfo} from '@/utils/apiError'

export interface ApiRequestOptions {
    /** the message of a failure, `false` for none */
    onError?: ErrorMessageType | `${ErrorMessageType}` | false
    /** what a failure does with the answer of before: a list keeps it, a single record (a recipe, an editor) does not */
    keep?: 'previous' | 'clear'
    /** also report a 404, where nothing on the screen shows the failure in place */
    report404?: boolean
}

export interface ApiRequest<P, T> {
    data: T | undefined
    state: 'idle' | 'loading' | 'ready' | 'error'
    error: unknown
    /** never rejects: a failure is in `state` and `error` */
    run: (params: P) => Promise<void>
    /** runs again with the arguments of the last run */
    retry: () => Promise<void>
    abort: () => void
    /** the last run was cancelled with nothing to show for it, neither an answer nor a failure */
    cancelled: boolean
}

export function useApiRequest<T, P = void>(fetcher: (signal: AbortSignal, params: P) => Promise<T>, options: ApiRequestOptions = {}): ApiRequest<P, T> {
    const {onError = ErrorMessageType.FETCH_ERROR, keep = 'previous', report404 = false} = options
    // taken now: a store cannot always be made once the answer is there. A request that reports nothing needs none
    const messages = onError === false ? undefined : useMessageStore()
    const startRequest = useLatestRequest()
    let controller: AbortController | undefined
    let last: {params: P} | undefined
    let answered = false
    let failure: {error: unknown} | undefined
    let disposed = false

    const request = reactive({data: undefined, state: 'idle', error: undefined, cancelled: false, run, retry, abort}) as unknown as ApiRequest<P, T>

    /** back to how the last run that finished left it */
    function restore() {
        if (failure) {
            request.error = failure.error
            request.state = 'error'
        } else {
            request.state = answered ? 'ready' : 'idle'
            request.cancelled = !answered
        }
    }

    async function run(params: P) {
        // a caller may only get here once its component is gone, after waiting for something else
        if (disposed) return
        controller?.abort()
        controller = new AbortController()
        const isLatest = startRequest()
        const signal = controller.signal
        last = {params}
        request.state = 'loading'
        request.error = undefined
        request.cancelled = false
        try {
            const data = await fetcher(signal, params)
            if (!isLatest()) return
            request.data = data
            answered = true
            failure = undefined
            request.state = 'ready'
        } catch (err) {
            if (!isLatest()) return
            const {aborted, status} = apiErrorInfo(err)
            if (aborted) {
                restore()
                return
            }
            if (keep === 'clear') {
                request.data = undefined
                answered = false
            }
            failure = {error: err}
            request.error = err
            request.state = 'error'
            if (onError !== false && (status !== 404 || report404)) messages?.addError(onError, err)
        }
    }

    async function retry() {
        if (last) await run(last.params)
    }

    function abort() {
        // a newer "request" that never asks, so that the answer under way is ignored
        startRequest()
        controller?.abort()
        if (request.state === 'loading') restore()
    }

    if (getCurrentScope()) onScopeDispose(() => {
        abort()
        disposed = true
    })

    return request
}
