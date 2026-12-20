/** The most rows the server returns in one page (its `max_page_size`): asking for more still gets this many. */
export const MAX_PAGE_SIZE = 200

/**
 * Every row of a paged list, for a screen that needs them all and shows no pages (a dialog's list of one recipe's books, say): the pages are read
 * one after the other, at the biggest size the server allows, until the count is reached. A page with nothing on it ends the read, so rows that
 * were deleted meanwhile cannot keep it going.
 */
export async function fetchAllPages<T>(fetchPage: (page: number, pageSize: number) => Promise<{count?: number, results?: T[]}>): Promise<T[]> {
    const rows: T[] = []
    for (let page = 1; ; page++) {
        const response = await fetchPage(page, MAX_PAGE_SIZE)
        rows.push(...(response.results ?? []))
        if (!response.results?.length || rows.length >= (response.count ?? 0)) return rows
    }
}
