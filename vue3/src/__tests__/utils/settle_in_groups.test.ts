import {describe, expect, it, vi} from 'vitest'
import {flushPromises} from '@vue/test-utils'
import {settleInGroups} from '@/utils/settle_in_groups'

describe('settleInGroups', () => {
    // select all can hand a dialog thousands of items: they must not all be sent to the server at once
    it('starts no more than a group at a time', async () => {
        const release: Array<() => void> = []
        const run = vi.fn(() => new Promise<void>(resolve => release.push(resolve)))
        settleInGroups([1, 2, 3, 4, 5], run, 2)
        await flushPromises()
        expect(run).toHaveBeenCalledTimes(2)

        release.splice(0).forEach(done => done())
        await flushPromises()
        expect(run).toHaveBeenCalledTimes(4)
    })

    it('goes on after a failure and finishes when all have been tried', async () => {
        const run = vi.fn((n: number) => n === 1 ? Promise.reject(new Error('boom')) : Promise.resolve())
        await settleInGroups([1, 2, 3], run, 2)
        expect(run.mock.calls.map(c => c[0])).toEqual([1, 2, 3])
    })
})
