import {Recipe, RecipeFromJSON, UserFileFromJSON} from "@/openapi";
import {PreparedMessage} from "@/stores/MessageStore";
import {DateTime} from "luxon";

/** Standard debounce delay for search/filter inputs (milliseconds) */
export const SEARCH_DEBOUNCE_MS = 300


/** a point in time as a short date and time, in the user's locale and time zone */
export function formatDateTime(date: Date): string {
    return DateTime.fromJSDate(date).toLocaleString(DateTime.DATETIME_SHORT)
}

/** A single subtitle segment: plain text, or text that links to a filtered route. */
export interface SubtitlePart {
    text: string
    to?: { name: string; query: Record<string, string | number> }
}

/**
 * Builds an item's subtitle as structured parts (used by both mobile and desktop
 * subtitle displays) so callers can render a `filterLink` column (e.g. the recipe
 * count) as a clickable link to the filtered search while keeping the rest as plain
 * text. A link is only emitted for a positive numeric value; 0 stays as plain text.
 */
export function buildSubtitleParts(
    item: any,
    columns: { key: string; field?: string; title: string; type?: string; filterLink?: { route: string; param: string } }[],
    t: (key: string) => string,
): SubtitlePart[] {
    const parts: SubtitlePart[] = []
    for (const col of columns) {
        const field = col.field ?? col.key
        const val = getNestedProperty(item, field)
        if (val == null || val === '' || val === false) continue
        if (typeof val === 'number' || typeof val === 'boolean') {
            const text = `${t(col.title)}: ${val}`
            if (col.filterLink && typeof val === 'number' && val > 0) {
                // "5 recipes" for a hierarchy node (Food/Keyword) means recipes tagged with
                // exactly that node - descendants (e.g. Apples/Oranges under Fruit) shouldn't
                // leak in via the search page's own include-children default.
                parts.push({text, to: {name: col.filterLink.route, query: {[col.filterLink.param]: item.id, includeChildren: 'false'}}})
            } else {
                parts.push({text})
            }
        } else if (col.type === 'datetime') {
            parts.push({text: formatDateTime(val)})
        } else {
            parts.push({text: String(val)})
        }
    }
    return parts
}

export function getNestedProperty(object: any, path: string): any {
    const pathParts = path.split('.');

    return pathParts.reduce((obj, key) => {
        if (obj && typeof obj === 'object') {
            return obj[key]
        } else {
            return undefined;
        }
    }, object);
}

/**
 * convert a string or an array of strings into an array of numbers
 * useful for query parameter transformation
 * @param param
 */
export function toNumberArray(param: string | string[]): number[] {
    return Array.isArray(param) ? param.map(Number) : [parseInt(param)];
}

/**
 * convert a string to a bool if its either "true" or "false", return undefined otherwise
 * @param param
 */
export function stringToBool(param: string): boolean | undefined {
    if (param == "true") {
        return true
    } else if (param == "false") {
        return false
    } else {
        return undefined
    }
}

/**
 * routeQueryParam transformer for boolean fields converting string bools to real bools
 */
export const boolOrUndefinedTransformer = {
    get: (value: string | null | undefined) => ((value == null) ? undefined : value == 'true'),
    set: (value: boolean | null | undefined) => ((value == null) ? undefined : value.toString())
}

/**
 * routeQueryParam transformer for number fields converting string numbers to real numbers and allowing undefined for resettable parameters
 */
export const numberOrUndefinedTransformer = {
    get: (value: string | null | undefined) => ((value == null) ? undefined : Number(value)),
    set: (value: number | string | null | undefined) => ((value == null) ? undefined : value.toString())
}

/** the list without `value` if it has it, otherwise with it added at the end while there are fewer than `max`; always a new list */
export function toggleInList<T>(list: readonly T[], value: T, max: number): T[] {
    const next = [...list]
    const index = next.indexOf(value)
    if (index >= 0) {
        next.splice(index, 1)
    } else if (next.length < max) {
        next.push(value)
    }
    return next
}

/** Run one call per item without letting a single failure stop the rest; returns how many succeeded/failed. */
export async function settleAll<T>(items: readonly T[], run: (item: T) => Promise<unknown>): Promise<{ok: number, failed: number}> {
    const results = await Promise.allSettled(items.map(item => run(item)))
    const ok = results.filter(r => r.status === 'fulfilled').length
    return {ok, failed: results.length - ok}
}
