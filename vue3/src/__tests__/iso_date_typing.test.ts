import {describe, expect, it} from 'vitest'
import {acceptIsoChar, parseIsoDate} from '@/utils/iso_date_typing'

describe('parseIsoDate', () => {
    it('reads a complete ISO date as that local day', () => {
        const date = parseIsoDate('2026-12-20')!
        expect([date.getFullYear(), date.getMonth() + 1, date.getDate()]).toEqual([2026, 12, 20])
    })

    it('ignores spaces around the date', () => {
        expect(parseIsoDate(' 2026-01-05 ')).toBeInstanceOf(Date)
    })

    it.each(['2026-02-30', '2026-13-01', '2026-00-10', '0099-01-01', '2026-1-5', '12/20/2026', '2026-12-20T10:00', ''])('refuses %s', (text) => {
        expect(parseIsoDate(text)).toBeNull()
    })

    it.each(['x2026-12-20', '12026-12-20', '2026-12-201', 'on 2026-12-20'])('refuses a date with more around it: %s', (text) => {
        expect(parseIsoDate(text)).toBeNull()
    })

    it('accepts the last day of a leap February and refuses it in other years', () => {
        expect(parseIsoDate('2028-02-29')).toBeInstanceOf(Date)
        expect(parseIsoDate('2027-02-29')).toBeNull()
    })
})

describe('acceptIsoChar', () => {
    it('builds an ISO date one character at a time', () => {
        let typed = ''
        for (const char of '2026-12-20') typed = acceptIsoChar(typed, char)!
        expect(typed).toBe('2026-12-20')
    })

    it('wants a dash after the year and after the month, and digits elsewhere', () => {
        expect(acceptIsoChar('2026', '5')).toBeNull()
        expect(acceptIsoChar('2026-1', '-')).toBeNull()
        expect(acceptIsoChar('2026-12', '/')).toBeNull()
        expect(acceptIsoChar('202', 'a')).toBeNull()
    })

    it('takes nothing once the date is complete', () => {
        expect(acceptIsoChar('2026-12-20', '1')).toBeNull()
    })
})
