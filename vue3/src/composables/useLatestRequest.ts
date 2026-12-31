/**
 * For requests that can be answered out of order: call the returned function as a request starts, and ask what it gives back, when the answer
 * arrives, whether no newer request has started since.
 */
export function useLatestRequest() {
    let latest = 0
    return function startRequest() {
        const request = ++latest
        return () => request === latest
    }
}
