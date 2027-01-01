/**
 * usePoll reads something the server is still working on until it is done, slows down as asked, gives up after a few failures, and stops with the
 * component that owns it.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {effectScope} from 'vue'
import {usePoll, type PollOptions} from '@/composables/usePoll'
import {ErrorMessageType} from '@/stores/MessageStore'

const addError = vi.fn()
vi.mock('@/stores/MessageStore', async importOriginal => ({
    ...await importOriginal<typeof import('@/stores/MessageStore')>(),
    useMessageStore: () => ({addError}),
}))

type Job = {running: boolean, n?: number}

function setup(read: () => Promise<Job>, options: PollOptions<Job> = {}) {
    const scope = effectScope()
    const job = scope.run(() => usePoll(read, options))!
    return {job, scope}
}

const running = () => vi.fn(async (): Promise<Job> => ({running: true}))

describe('usePoll', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        addError.mockClear()
    })
    afterEach(() => vi.useRealTimers())

    it('reads at once on start, then every second until the answer is no longer running', async () => {
        const read = vi.fn()
            .mockResolvedValueOnce({running: true, n: 1})
            .mockResolvedValue({running: false, n: 2})
        const {job} = setup(read)
        expect(job.state).toBe('idle')
        expect(read).not.toHaveBeenCalled()

        job.start()
        expect(job.state).toBe('polling')
        await vi.advanceTimersByTimeAsync(0)
        expect(job.data).toEqual({running: true, n: 1})

        await vi.advanceTimersByTimeAsync(999)
        expect(read).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(1)
        expect(job.data).toEqual({running: false, n: 2})
        expect(job.state).toBe('done')
        await vi.advanceTimersByTimeAsync(5000)
        expect(read).toHaveBeenCalledTimes(2)
    })

    it('ends on the test it is given', async () => {
        const read = vi.fn().mockResolvedValue({running: true, n: 3})
        const {job} = setup(read, {until: r => r.n === 3})
        job.start()
        await vi.advanceTimersByTimeAsync(5000)
        expect(read).toHaveBeenCalledTimes(1)
        expect(job.state).toBe('done')
    })

    it('waits longer each round, up to the most', async () => {
        const read = running()
        const {job} = setup(read, {every: 100, backoff: 2, max: 350})
        job.start()
        await vi.advanceTimersByTimeAsync(0)
        let calls = 1
        for (const wait of [100, 200, 350, 350]) {
            await vi.advanceTimersByTimeAsync(wait - 1)
            expect(read).toHaveBeenCalledTimes(calls)
            await vi.advanceTimersByTimeAsync(1)
            expect(read).toHaveBeenCalledTimes(++calls)
        }
        job.stop()
    })

    it('gives up after five failures in a row, and says so once', async () => {
        const failure = new Error('gone')
        const read = vi.fn(() => Promise.reject(failure))
        const {job} = setup(read)
        job.start()
        await vi.advanceTimersByTimeAsync(3000)
        expect(job.state).toBe('polling')
        expect(addError).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(60000)
        expect(read).toHaveBeenCalledTimes(5)
        expect(job.state).toBe('failed')
        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
    })

    it('counts failures in a row only', async () => {
        const read = vi.fn()
        for (let i = 0; i < 2; i++) {
            read.mockRejectedValueOnce(new Error('blip')).mockResolvedValueOnce({running: true})
        }
        read.mockResolvedValue({running: false})
        const {job} = setup(read, {retries: 2})
        job.start()
        await vi.advanceTimersByTimeAsync(10000)
        expect(job.state).toBe('done')
        expect(addError).not.toHaveBeenCalled()
    })

    it('gives the failure to onError instead, when there is one', async () => {
        const failure = new Error('gone')
        const onError = vi.fn()
        const {job} = setup(() => Promise.reject(failure), {retries: 1, onError})
        job.start()
        await vi.advanceTimersByTimeAsync(0)
        expect(onError.mock.calls).toEqual([[failure]])
        expect(addError).not.toHaveBeenCalled()
    })

    it('stops when told to, and takes no answer that comes after', async () => {
        let resolve!: (job: Job) => void
        const read = vi.fn(() => new Promise<Job>(r => {
            resolve = r
        }))
        const {job} = setup(read)
        job.start()
        job.stop()
        expect(read).toHaveBeenCalledTimes(1)
        expect(job.state).toBe('idle')
        resolve({running: true})
        await vi.advanceTimersByTimeAsync(5000)
        expect(job.data).toBeUndefined()
        expect(read).toHaveBeenCalledTimes(1)
    })

    it('is one poll after a second start', async () => {
        const read = running()
        const {job} = setup(read)
        job.start()
        await vi.advanceTimersByTimeAsync(0)
        job.start()
        await vi.advanceTimersByTimeAsync(0)
        read.mockClear()
        await vi.advanceTimersByTimeAsync(1000)
        expect(read).toHaveBeenCalledTimes(1)
        job.stop()
    })

    it('forgets the answer of the job before on a new start', async () => {
        const read = vi.fn()
            .mockResolvedValueOnce({running: false, n: 1})
            .mockReturnValue(new Promise<Job>(() => {}))
        const {job} = setup(read)
        job.start()
        await vi.advanceTimersByTimeAsync(0)
        expect(job.data).toEqual({running: false, n: 1})
        job.start()
        expect(job.data).toBeUndefined()
        job.stop()
    })

    it('stops with its owner, and cannot be started again after', async () => {
        const read = running()
        const {job, scope} = setup(read)
        job.start()
        await vi.advanceTimersByTimeAsync(0)
        scope.stop()
        await vi.advanceTimersByTimeAsync(5000)
        expect(read).toHaveBeenCalledTimes(1)
        job.start()
        await vi.advanceTimersByTimeAsync(5000)
        expect(read).toHaveBeenCalledTimes(1)
    })
})
