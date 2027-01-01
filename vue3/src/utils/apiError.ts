/**
 * What went wrong with a request, read without throwing: a rejection may carry no response at all (offline, aborted), so screens ask here
 * instead of reading `err.response`.
 */
export interface ApiErrorInfo {
    /** the HTTP status, when the server answered */
    status: number | undefined
    /** no answer came */
    offline: boolean
    /** the request was cancelled, which is no failure */
    aborted: boolean
    message: string | undefined
}

/** what fetch says when no answer comes, in Chromium, Firefox and Safari; other TypeErrors are bugs */
const NO_ANSWER = /failed to fetch|networkerror|load failed/i

export function apiErrorInfo(err: unknown): ApiErrorInfo {
    const error = err as any
    // the generated client wraps what fetch threw, an abort included, in a FetchError
    const thrown = error?.name === 'FetchError' ? error.cause : error
    // a wrapper of another name that carries the abort as its cause is a cancellation all the same
    const aborted = thrown?.name === 'AbortError' || error?.cause?.name === 'AbortError'
    return {
        status: error?.response?.status,
        offline: !aborted && (error?.name === 'FetchError' || (thrown instanceof TypeError && NO_ANSWER.test(thrown.message))),
        aborted,
        message: typeof err === 'string' ? err : error?.message,
    }
}

/** The JSON body of an error answer, or undefined when there is none. A copy is read, so the body can still be read by whoever reports it. */
export async function apiErrorBody(err: unknown): Promise<unknown> {
    try {
        return await (err as any).response.clone().json()
    } catch {
        return undefined
    }
}
