/** Runs one call per item, a group at a time; a failure stops neither the rest of its group nor the groups after it. */
export async function settleInGroups<T>(items: T[], run: (item: T) => Promise<unknown>, size = 5): Promise<void> {
    for (let start = 0; start < items.length; start += size) {
        await Promise.allSettled(items.slice(start, start + size).map(run))
    }
}
