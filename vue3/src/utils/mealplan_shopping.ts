export interface MealplanShoppingAction {
    /** send addshopping=true so the backend silently adds all non-pantry ingredients on create */
    addshopping: boolean
    /** open the editable AddToShoppingDialog preview after the plan is created */
    openPreview: boolean
}

/**
 * Decide how a new meal plan's "add to shopping" intent is fulfilled (D11 P2a).
 *
 * It is always the editable preview, so the user chooses what actually lands on the list. The browser-remembered
 * "skip preview" fast path (the one-click silent backend auto-add) is deprecated and no longer used here.
 */
export function resolveMealplanShoppingAction(wantsShopping: boolean): MealplanShoppingAction {
    if (!wantsShopping) return { addshopping: false, openPreview: false }
    return { addshopping: false, openPreview: true }
}

/** one row of the bulk shopping review: the entry as its review holds it (its tick is written through), the amount scaled to the meal plan servings, and the recipe it is for */
export interface MergeRow {
    entry: {food: {id?: number, name?: string} | null, unit: {id?: number, name?: string} | null, checked: boolean}
    amount: number
    source: string
}

/** a food in a unit as the merged view shows it: the rows behind it are summed, and ticked together */
export interface MergedLine<R extends MergeRow = MergeRow> {
    key: string
    food: R['entry']['food']
    unit: R['entry']['unit']
    amount: number
    sources: string[]
    rows: R[]
    checked: boolean
    indeterminate: boolean
}

/**
 * One line per food and unit across every row: the same food in the same unit is summed, a different unit is its own line (nothing is
 * converted), and a row with no food is never merged. Lines keep the order the food first appears in.
 */
export function mergeShoppingRows<R extends MergeRow>(rows: R[]): MergedLine<R>[] {
    const lines = new Map<string, MergedLine<R>>()
    rows.forEach((row, index) => {
        const {food, unit} = row.entry
        const key = food?.id != null ? `${food.id}|${unit?.id ?? 0}` : `row${index}`
        let line = lines.get(key)
        if (!line) {
            line = {key, food, unit, amount: 0, sources: [], rows: [], checked: false, indeterminate: false}
            lines.set(key, line)
        }
        line.amount = Number((line.amount + row.amount).toFixed(4))
        if (!line.sources.includes(row.source)) line.sources.push(row.source)
        line.rows.push(row)
    })
    lines.forEach(line => {
        const ticked = line.rows.filter(r => r.entry.checked).length
        line.checked = ticked === line.rows.length
        line.indeterminate = ticked > 0 && ticked < line.rows.length
    })
    return [...lines.values()]
}

/** ticks or clears every row behind a merged line, which is the same row the by-recipe view shows */
export function setMergedLineChecked(line: MergedLine, checked: boolean) {
    line.rows.forEach(r => { r.entry.checked = checked })
}
