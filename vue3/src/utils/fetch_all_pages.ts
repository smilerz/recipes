/** Every result of a paged endpoint: page after page until there are as many as it counted. */
export async function fetchAllPages<T>(fetch: (page: number) => Promise<{results: T[], count: number}>): Promise<T[]> {
    const all: T[] = []
    for (let page = 1; ; page++) {
        const {results, count} = await fetch(page)
        all.push(...results)
        if (all.length >= count || results.length === 0) return all
    }
}
