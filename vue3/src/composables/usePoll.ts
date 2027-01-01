/**
 * Reads something the server is still working on until it is done. Unlike pollWhileRunning it stops with the component that owns it, can wait
 * longer each round, and rides out a failed read: it gives up only after `retries` failures in a row, and then says so.
 */
import {getCurrentScope, onScopeDispose, reactive} from 'vue'
import {useLatestRequest} from '@/composables/useLatestRequest'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'

export interface PollOptions<T> {
    /** milliseconds between an answer and the next read */
    every?: number
    /** what the wait is multiplied by each round */
    backoff?: number
    /** the longest wait */
    max?: number
    /** failures in a row that end the poll */
    retries?: number
    /** whether an answer is the last; by default, one that is no longer running */
    until?: (result: T) => boolean
    /** told once, when the poll gives up; by default a fetch error is shown */
    onError?: (err: unknown) => void
}

export interface Poll<T> {
    data: T | undefined
    state: 'idle' | 'polling' | 'done' | 'failed'
    /** reads at once; a poll under way is replaced */
    start: () => void
    stop: () => void
}

export function usePoll<T extends {running?: boolean}>(read: () => Promise<T>, options: PollOptions<T> = {}): Poll<T> {
    const {every = 1000, backoff = 1, max = 10000, retries = 5, until = (result: T) => !result.running, onError} = options
    const messages = useMessageStore()
    const startPoll = useLatestRequest()
    let isCurrent = startPoll()
    let timer: ReturnType<typeof setTimeout> | undefined
    let disposed = false

    const poll = reactive({data: undefined, state: 'idle', start, stop}) as unknown as Poll<T>

    async function round(current: () => boolean, wait: number, failures: number) {
        try {
            const result = await read()
            if (!current()) return
            poll.data = result
            if (until(result)) {
                poll.state = 'done'
                return
            }
            failures = 0
        } catch (err) {
            if (!current()) return
            if (++failures >= retries) {
                poll.state = 'failed'
                if (onError) onError(err)
                else messages.addError(ErrorMessageType.FETCH_ERROR, err)
                return
            }
        }
        timer = setTimeout(() => round(current, Math.min(wait * backoff, max), failures), wait)
    }

    function halt() {
        clearTimeout(timer)
        isCurrent = startPoll()
    }

    function start() {
        // a caller may only get here once its component is gone, after waiting for the job to be created
        if (disposed) return
        halt()
        // the answer of the job before would pass for this one's
        poll.data = undefined
        poll.state = 'polling'
        round(isCurrent, Math.min(every, max), 0)
    }

    function stop() {
        halt()
        if (poll.state === 'polling') poll.state = 'idle'
    }

    if (getCurrentScope()) onScopeDispose(() => {
        stop()
        disposed = true
    })

    return poll
}
