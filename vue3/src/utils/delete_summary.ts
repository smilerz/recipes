import {DeleteSummary} from "@/openapi";
import {api} from "@/api/client";

/** what deleting each of these items would touch */
export async function fetchDeleteSummaries(model: string, ids: number[]): Promise<DeleteSummary[]> {
    const client = api() as unknown as Record<string, (params: {ids: number[]}) => Promise<DeleteSummary[]>>
    return await client[`api${model}DeleteSummaryList`]({ids})
}

/** the same, with none when the server cannot be asked */
async function deleteSummaries(model: string, ids: number[]): Promise<DeleteSummary[]> {
    try {
        return await fetchDeleteSummaries(model, ids)
    } catch {
        return []
    }
}

/** what a delete of this item would touch; undefined when the server cannot be asked */
async function deleteSummary(model: string, id: number): Promise<DeleteSummary | undefined> {
    return (await deleteSummaries(model, [id]))[0]
}

/**
 * Whether deleting this item touches nothing else, so a plain confirmation is enough; anything else is deleted from the delete page,
 * which lists what is affected. When the server cannot be asked the answer is no: the delete page is the careful way.
 */
export async function deletesOnlyItself(model: string, id: number): Promise<boolean> {
    const row = await deleteSummary(model, id)
    return !!row && row.protecting + row.cascading + row.nulling === 0
}

/** the sentence a confirmation adds when shopping list items would go with the item, or nothing */
export async function shoppingNote(model: string, id: number, t: (key: string, values: Record<string, unknown>) => string): Promise<string> {
    const count = (await deleteSummary(model, id))?.shopping ?? 0
    return count > 0 ? t('ShoppingItemsDeletedToo', {count}) : ''
}
