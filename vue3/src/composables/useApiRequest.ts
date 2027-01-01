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
}

export function useApiRequest<T, P = void>(fetcher: (signal: AbortSignal, params: P) => Promise<T>, options: ApiRequestOptions = {}): ApiRequest<P, T> {
    const {onError = ErrorMessageType.FETCH_ERROR, keep = 'previous'} = options
    // taken now: a store cannot always be made once the answer is there
    const messages = useMessageStore()
    const startRequest = useLatestRequest()
    let controller: AbortController | undefined
    let last: {params: P} | undefined
    let answered = false

    const request = reactive({data: undefined, state: 'idle', error: undefined, run, retry, abort}) as unknown as ApiRequest<P, T>

    const settled = () => answered ? 'ready' : 'idle'

    async function run(params: P) {
        controller?.abort()
        controller = new AbortController()
        const isLatest = startRequest()
        const signal = controller.signal
        last = {params}
        request.state = 'loading'
        request.error = undefined
        try {
            const data = await fetcher(signal, params)
            if (!isLatest()) return
            request.data = data
            answered = true
            request.state = 'ready'
        } catch (err) {
            if (!isLatest()) return
            const {aborted, status} = apiErrorInfo(err)
            if (aborted) {
                request.state = settled()
                return
            }
            if (keep === 'clear') {
                request.data = undefined
                answered = false
            }
            request.error = err
            request.state = 'error'
            if (onError !== false && status !== 404) messages.addError(onError, err)
        }
    }

    async function retry() {
        if (last) await run(last.params)
    }

    function abort() {
        // a newer "request" that never asks, so that the answer under way is ignored
        startRequest()
        controller?.abort()
        if (request.state === 'loading') request.state = settled()
    }

    if (getCurrentScope()) onScopeDispose(abort)

    return request
}
