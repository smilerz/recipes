import {describe, expect, it, vi} from 'vitest'
import {fetchAllPages} from '@/utils/fetch_all_pages'

describe('fetchAllPages', () => {
    it('asks for page after page until it has as many as the count', async () => {
        const fetch = vi.fn(async (page: number) => ({results: page === 1 ? [1, 2] : [3], count: 3}))
        expect(await fetchAllPages(fetch)).toEqual([1, 2, 3])
        expect(fetch.mock.calls).toEqual([[1], [2]])
    })

    it('stops at an empty page, even when the count said there was more', async () => {
        const fetch = vi.fn(async (page: number) => ({results: page === 1 ? [1] : [], count: 5}))
        expect(await fetchAllPages(fetch)).toEqual([1])
        expect(fetch).toHaveBeenCalledTimes(2)
    })
})
