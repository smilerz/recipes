/**
 * No mojibake: UTF-8 text that was read as Latin-1 or Windows-1252 and saved again ("Âµg" for "µg", "Ã©" for "é", "â€™" for "’").
 * There is no exception list: the text is retyped.
 */
import {describe, expect, it} from 'vitest'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'

const modules = import.meta.glob(['../**/*.{vue,ts,js,json}', '!../__tests__/**'], {query: '?raw', import: 'default', eager: true}) as Record<string, string>
// a stylesheet imported in a test is empty, even as ?raw: read those from disk
const styles = Object.keys(import.meta.glob('../**/*.css')).map(key => [key, readFileSync(resolve(__dirname, key), 'utf-8')] as const)
const sources: Record<string, string> = {...modules, ...Object.fromEntries(styles)}

/** Â or Ã followed by a UTF-8 continuation byte read as Latin-1 or Windows-1252, or the start of a curly quote or dash read as the latter */
const MOJIBAKE = /[\u00c2\u00c3][\u0080-\u00bf\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]|\u00e2\u20ac/

const brokenLines = (text: string) => text.split('\n').filter(line => MOJIBAKE.test(line)).length

describe('encoding', () => {
    it('finds mojibake, and not the text it was made from or accented words', () => {
        expect(brokenLines('Selenium [\u00c2\u00b5g]\ncaf\u00c3\u00a9\nit\u00e2\u20ac\u2122s')).toBe(3)
        expect(brokenLines('Selenium [\u00b5g]\ncaf\u00e9\nit\u2019s\nS\u00c3O JO\u00c3O\n\u00c2ge')).toBe(0)
    })

    // Windows-1252 reads the second byte of ß, Ü, Ö, Ä and É as Ÿ, œ, –, „ and ‰, not as Latin-1 control characters
    it('finds mojibake whose second character is one only Windows-1252 has', () => {
        expect(brokenLines('Gr\u00c3\u0178e\n\u00c3\u0153ber\n\u00c3\u2013l\n\u00c3\u201epfel\n\u00c3\u2030t\u00e9')).toBe(5)
        expect(brokenLines('Gr\u00f6\u00dfe\n\u00dcber\n\u00d6l \u2013 \u00c4pfel\n\u00c9t\u00e9')).toBe(0)
    })

    it('reads the scripts and stylesheets too', () => {
        for (const path of ['../assets/bookmarklet_v3.js', '../assets/vueform.css']) {
            expect(sources[path]?.length, path).toBeGreaterThan(0)
        }
    })

    it('has none in the sources or the locale files', () => {
        expect(Object.keys(sources).length).toBeGreaterThan(300)
        const found = Object.entries(sources)
            .map(([key, text]) => [key.replace(/^\.\.\//, ''), brokenLines(text)] as const)
            .filter(([, lines]) => lines > 0)
        expect(found, 'retype the characters that were saved in the wrong encoding').toEqual([])
    })
})
