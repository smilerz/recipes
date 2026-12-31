/**
 * Reads something the server is still working on, once a second until an answer says it is no longer running.
 * A failed read ends it; without `onError` the rejection is left to the caller. It is not stopped when a component goes away.
 */
export function pollWhileRunning<T extends {running?: boolean}>(read: () => Promise<T>, onResult: (result: T) => void, onError?: (err: any) => void): Promise<void> {
    const round = read().then(result => {
        onResult(result)
        if (result.running) {
            setTimeout(() => pollWhileRunning(read, onResult, onError), 1000)
        }
    })
    return onError ? round.catch(onError) : round
}
