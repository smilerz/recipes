import {describe, expect, it, vi} from 'vitest'
import {fetchAllPages, MAX_PAGE_SIZE} from '@/utils/paging_utils'

/** A server of `total` numbered rows that pages like the API: `size` is capped at MAX_PAGE_SIZE and `cap` (a smaller server limit) if given. */
function server(total: number, cap = MAX_PAGE_SIZE) {
    const rows = Array.from({length: total}, (_, i) => i + 1)
    return vi.fn(async (page: number, pageSize: number) => {
        const size = Math.min(pageSize, cap)
        return {count: total, results: rows.slice((page - 1) * size, page * size)}
    })
}

describe('fetchAllPages', () => {
    it('asks for the biggest page the server allows', async () => {
        const fetchPage = server(3)
        await fetchAllPages(fetchPage)
        expect(fetchPage).toHaveBeenCalledWith(1, MAX_PAGE_SIZE)
    })

    it('one page is one request', async () => {
        const fetchPage = server(3)
        expect(await fetchAllPages(fetchPage)).toEqual([1, 2, 3])
        expect(fetchPage).toHaveBeenCalledTimes(1)
    })

    it('keeps asking until every row is read, in order', async () => {
        const fetchPage = server(450)
        const rows = await fetchAllPages(fetchPage)
        expect(rows).toHaveLength(450)
        expect(rows[0]).toBe(1)
        expect(rows[449]).toBe(450)
        expect(fetchPage.mock.calls.map(c => c[0])).toEqual([1, 2, 3])
    })

    it('follows what the server really returned when it pages smaller than asked', async () => {
        const fetchPage = server(5, 2)
        expect(await fetchAllPages(fetchPage)).toEqual([1, 2, 3, 4, 5])
        expect(fetchPage).toHaveBeenCalledTimes(3)
    })

    it('stops on an empty page even if the count says there is more (rows deleted meanwhile)', async () => {
        const fetchPage = vi.fn(async (page: number) => ({count: 10, results: page === 1 ? [1, 2] : []}))
        expect(await fetchAllPages(fetchPage)).toEqual([1, 2])
        expect(fetchPage).toHaveBeenCalledTimes(2)
    })

    it('nothing is an empty list', async () => {
        expect(await fetchAllPages(server(0))).toEqual([])
        expect(await fetchAllPages(async () => ({}))).toEqual([])
    })
})
