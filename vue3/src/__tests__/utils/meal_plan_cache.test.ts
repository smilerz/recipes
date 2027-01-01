import {describe, it, expect} from 'vitest'
import {makeMealPlan} from '@/__tests__/factories'
import {FRESH_MS, KEEP_MS, addSpan, covers, invalidateSpans, overlaps, parseCache, pruneToSpans, serializeCache} from '@/utils/meal_plan_cache'

const NOW = Date.UTC(2026, 11, 20, 12)

describe('covers', () => {
    it('is true when one fresh span holds every day asked for', () => {
        expect(covers([{from: '2026-12-01', to: '2026-12-31', at: NOW - 1000}], '2026-12-10', '2026-12-20', NOW, FRESH_MS)).toBe(true)
    })

    it('is true when fresh spans that touch together hold every day', () => {
        const spans = [{from: '2026-12-01', to: '2026-12-10', at: NOW}, {from: '2026-12-11', to: '2026-12-20', at: NOW}]
        expect(covers(spans, '2026-12-05', '2026-12-15', NOW, FRESH_MS)).toBe(true)
    })

    it('is false when a day in between is missing', () => {
        const spans = [{from: '2026-12-01', to: '2026-12-10', at: NOW}, {from: '2026-12-12', to: '2026-12-20', at: NOW}]
        expect(covers(spans, '2026-12-05', '2026-12-15', NOW, FRESH_MS)).toBe(false)
    })

    it('is false for a span older than the fresh time, but true when freshness is not asked for', () => {
        const spans = [{from: '2026-12-01', to: '2026-12-31', at: NOW - FRESH_MS - 1}]
        expect(covers(spans, '2026-12-10', '2026-12-12', NOW, FRESH_MS)).toBe(false)
        expect(covers(spans, '2026-12-10', '2026-12-12', NOW)).toBe(true)
    })

    it('is false with no spans', () => {
        expect(covers([], '2026-12-10', '2026-12-12', NOW, FRESH_MS)).toBe(false)
    })
})

describe('addSpan', () => {
    it('drops spans the new one holds entirely and keeps the others', () => {
        const spans = [{from: '2026-12-05', to: '2026-12-06', at: NOW - 5}, {from: '2026-11-01', to: '2026-11-02', at: NOW - 5}]
        const result = addSpan(spans, '2026-12-01', '2026-12-31', NOW)
        expect(result.map(s => s.from).sort()).toEqual(['2026-11-01', '2026-12-01'])
    })

    it('forgets spans that were fetched longer ago than the cache is kept', () => {
        const spans = [{from: '2026-11-01', to: '2026-11-02', at: NOW - KEEP_MS - 1}]
        expect(addSpan(spans, '2026-12-01', '2026-12-02', NOW)).toEqual([{from: '2026-12-01', to: '2026-12-02', at: NOW}])
    })
})

describe('invalidateSpans', () => {
    it('keeps what is covered but makes none of it fresh', () => {
        const spans = invalidateSpans([{from: '2026-12-01', to: '2026-12-31', at: NOW}])
        expect(covers(spans, '2026-12-10', '2026-12-12', NOW, FRESH_MS)).toBe(false)
        expect(covers(spans, '2026-12-10', '2026-12-12', NOW)).toBe(true)
    })

    it('does not have them forgotten when another stretch is fetched next', () => {
        const spans = addSpan(invalidateSpans([{from: '2026-12-01', to: '2026-12-31', at: NOW}]), '2027-01-01', '2027-01-07', NOW)
        expect(covers(spans, '2026-12-10', '2026-12-12', NOW)).toBe(true)
        expect(covers(spans, '2026-12-10', '2026-12-12', NOW, FRESH_MS)).toBe(false)
    })
})

describe('overlaps', () => {
    it('is true for a one-day entry inside the range and false outside', () => {
        const plan = makeMealPlan({fromDate: new Date(2026, 11, 10, 18), toDate: new Date(2026, 11, 10, 19)})
        expect(overlaps(plan, '2026-12-10', '2026-12-10')).toBe(true)
        expect(overlaps(plan, '2026-12-11', '2026-12-20')).toBe(false)
    })

    it('is true for an entry that runs into the range from before', () => {
        const plan = makeMealPlan({fromDate: new Date(2026, 11, 8), toDate: new Date(2026, 11, 12)})
        expect(overlaps(plan, '2026-12-11', '2026-12-20')).toBe(true)
    })

    it('treats an entry without an end as lasting its first day', () => {
        const plan = makeMealPlan({fromDate: new Date(2026, 11, 10), toDate: undefined})
        expect(overlaps(plan, '2026-12-10', '2026-12-10')).toBe(true)
        expect(overlaps(plan, '2026-12-11', '2026-12-11')).toBe(false)
    })
})

describe('pruneToSpans', () => {
    it('keeps the entries that lie in a span and drops the rest', () => {
        const inside = makeMealPlan({id: 1, fromDate: new Date(2026, 11, 10), toDate: new Date(2026, 11, 10)})
        const outside = makeMealPlan({id: 2, fromDate: new Date(2026, 5, 10), toDate: new Date(2026, 5, 10)})
        expect(pruneToSpans([inside, outside], [{from: '2026-12-01', to: '2026-12-31', at: NOW}]).map(p => p.id)).toEqual([1])
    })
})

describe('serializeCache / parseCache', () => {
    it('brings the dates of an entry back as dates', () => {
        const plan = makeMealPlan({id: 7, fromDate: new Date(2026, 11, 10, 18), toDate: new Date(2026, 11, 10, 19)})
        const back = parseCache(serializeCache({owner: '1:2', plans: [plan], spans: [{from: '2026-12-10', to: '2026-12-10', at: NOW}]}))!

        expect(back.owner).toBe('1:2')
        expect(back.plans[0].fromDate).toBeInstanceOf(Date)
        expect(back.plans[0].fromDate.getTime()).toBe(plan.fromDate.getTime())
        expect(back.plans[0].toDate!.getTime()).toBe(plan.toDate!.getTime())
        expect(back.spans).toEqual([{from: '2026-12-10', to: '2026-12-10', at: NOW}])
    })

    it('leaves a note that only looks like a date as text', () => {
        const plan = makeMealPlan({id: 8, note: '2026-12-10T18:00:00.000Z'})
        expect(parseCache(serializeCache({owner: 'a', plans: [plan], spans: []}))!.plans[0].note).toBe('2026-12-10T18:00:00.000Z')
    })

    it('gives nothing for text that is not a cache', () => {
        expect(parseCache('')).toBeNull()
        expect(parseCache('not json')).toBeNull()
        expect(parseCache('{"x": 1}')).toBeNull()
    })
})
