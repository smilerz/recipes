import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {pollWhileRunning} from '@/composables/usePolling'

describe('pollWhileRunning', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('hands over every answer, asking again a second later until one is not running', async () => {
        const read = vi.fn()
            .mockResolvedValueOnce({running: true, n: 1})
            .mockResolvedValue({running: false, n: 2})
        const onResult = vi.fn()

        await pollWhileRunning(read, onResult)
        expect(onResult.mock.calls).toEqual([[{running: true, n: 1}]])

        await vi.advanceTimersByTimeAsync(999)
        expect(read).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(1)
        expect(onResult.mock.calls[1]).toEqual([{running: false, n: 2}])
        await vi.advanceTimersByTimeAsync(5000)
        expect(read).toHaveBeenCalledTimes(2)
    })

    it('gives a failed read to onError, on any round, and stops', async () => {
        const failure = new Error('gone')
        const read = vi.fn().mockResolvedValueOnce({running: true}).mockRejectedValue(failure)
        const onError = vi.fn()

        await pollWhileRunning(read, () => {}, onError)
        await vi.advanceTimersByTimeAsync(5000)

        expect(onError.mock.calls).toEqual([[failure]])
        expect(read).toHaveBeenCalledTimes(2)
    })

    it('leaves a failed read rejected when there is no onError', async () => {
        const failure = new Error('gone')

        await expect(pollWhileRunning(() => Promise.reject(failure), () => {})).rejects.toBe(failure)
    })
})
