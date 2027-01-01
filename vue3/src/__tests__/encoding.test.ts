/**
 * No mojibake: UTF-8 text that was read as Latin-1 or Windows-1252 and saved again ("Âµg" for "µg", "Ã©" for "é", "â€™" for "’").
 * There is no exception list: the text is retyped.
 */
import {describe, expect, it} from 'vitest'

const sources = import.meta.glob(['../**/*.{vue,ts,json}', '!../__tests__/**'], {query: '?raw', import: 'default', eager: true}) as Record<string, string>

/** Â or Ã followed by a UTF-8 continuation byte read as Latin-1, or the start of a curly quote or dash read as Windows-1252 */
const MOJIBAKE = /[\u00c2\u00c3][\u0080-\u00bf]|\u00e2\u20ac/

const brokenLines = (text: string) => text.split('\n').filter(line => MOJIBAKE.test(line)).length

describe('encoding', () => {
    it('finds mojibake, and not the text it was made from or accented words', () => {
        expect(brokenLines('Selenium [\u00c2\u00b5g]\ncaf\u00c3\u00a9\nit\u00e2\u20ac\u2122s')).toBe(3)
        expect(brokenLines('Selenium [\u00b5g]\ncaf\u00e9\nit\u2019s\nS\u00c3O JO\u00c3O\n\u00c2ge')).toBe(0)
    })

    it('has none in the sources or the locale files', () => {
        expect(Object.keys(sources).length).toBeGreaterThan(300)
        const found = Object.entries(sources)
            .map(([key, text]) => [key.replace(/^\.\.\//, ''), brokenLines(text)] as const)
            .filter(([, lines]) => lines > 0)
        expect(found, 'retype the characters that were saved in the wrong encoding').toEqual([])
    })
})
