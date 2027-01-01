import {DateTime} from 'luxon'
import type {MealPlan} from '@/openapi'

/** a stretch of days the meal plan was asked for, when (ms) it was asked, so the store knows what it may show without asking again */
export type CacheSpan = {from: string, to: string, at: number, stale?: boolean}
export type MealPlanCache = {owner: string, plans: MealPlan[], spans: CacheSpan[]}

/** a stretch fetched less than this long ago is not asked for again */
export const FRESH_MS = 15 * 60 * 1000
/** a stretch fetched longer ago than this is forgotten, with the entries that lie only in it */
export const KEEP_MS = 7 * 24 * 60 * 60 * 1000

export function isoDay(date: Date): string {
    return DateTime.fromJSDate(date).toISODate() as string
}

function nextDay(day: string): string {
    return DateTime.fromISO(day).plus({days: 1}).toISODate() as string
}

/** every day of [from, to] lies in a span (when freshMs is given, only spans fetched less than freshMs ago and not invalidated since count) */
export function covers(spans: CacheSpan[], from: string, to: string, now: number, freshMs?: number): boolean {
    const usable = spans.filter(s => freshMs === undefined || (!s.stale && now - s.at < freshMs)).sort((a, b) => a.from.localeCompare(b.from))
    let reach = from // the first day not yet known to be covered
    for (const span of usable) {
        if (span.from > reach) break
        if (span.to >= reach) reach = nextDay(span.to)
        if (reach > to) return true
    }
    return reach > to
}

/** record that [from, to] was fetched now; spans it holds entirely, and spans kept too long, go */
export function addSpan(spans: CacheSpan[], from: string, to: string, now: number): CacheSpan[] {
    return [...spans.filter(s => now - s.at <= KEEP_MS && !(s.from >= from && s.to <= to)), {from, to, at: now}]
}

/** what is kept stays shown, but none of it counts as fresh: the next ask goes to the server */
export function invalidateSpans(spans: CacheSpan[]): CacheSpan[] {
    // `at` stays: it says how long the days are kept
    return spans.map(s => ({...s, stale: true}))
}

/** the entry lies, wholly or in part, in [from, to] (an entry without an end lasts its first day) */
export function overlaps(plan: MealPlan, from: string, to: string): boolean {
    const start = isoDay(plan.fromDate)
    const end = isoDay(plan.toDate ?? plan.fromDate)
    return start <= to && end >= from
}

export function pruneToSpans(plans: MealPlan[], spans: CacheSpan[]): MealPlan[] {
    return plans.filter(plan => spans.some(s => overlaps(plan, s.from, s.to)))
}

export function serializeCache(cache: MealPlanCache): string {
    return JSON.stringify(cache)
}

// the generated client holds dates as Date, and a Date is stored as text: only the fields named like a date come back as one
const DATE_FIELD = /(Date|At|Cooked)$/
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/

export function parseCache(raw: string): MealPlanCache | null {
    try {
        const value = JSON.parse(raw, (key, v) => (typeof v === 'string' && DATE_FIELD.test(key) && ISO_DATE_TIME.test(v) ? new Date(v) : v))
        if (value && typeof value.owner === 'string' && Array.isArray(value.plans) && Array.isArray(value.spans)) return value as MealPlanCache
    } catch {
        // not a cache
    }
    return null
}
