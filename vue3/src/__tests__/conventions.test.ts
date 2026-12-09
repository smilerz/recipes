/**
 * The design-system conventions that can be checked in the sources, so a new violation fails the test that adds it (decided 2026-12-09).
 *
 * STRICT rules have no violations now and allow none (a listed exception names the file and the reason).
 *
 * RATCHET rules already have violations in old code: each file may have no more than the number recorded in conventionBaseline.json, so nothing
 * new gets in, and a file that improves must lower its number (the test says so), so the baseline only goes down and what was fixed stays
 * fixed. After a fix: UPDATE_CONVENTION_BASELINE=1 yarn test conventions, and commit the file.
 *
 * The checks are heuristics over the text of the components, not a parser: they look at the template and the styles (not the script, where a
 * colour swatch array is data), and a false hit in old code is simply in the baseline.
 */
import {describe, expect, it} from 'vitest'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import baseline from './conventionBaseline.json'

const sources = import.meta.glob(['../**/*.vue', '!../__tests__/**'], {query: '?raw', import: 'default', eager: true}) as Record<string, string>
const relative = (key: string) => key.replace(/^\.\.\//, '')

const section = (text: string, tag: string): string => {
    if (tag === 'template') {
        const start = text.indexOf('<template>')
        const end = text.lastIndexOf('</template>')
        return start >= 0 && end > start ? text.slice(start, end) : ''
    }
    return [...text.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))].map(m => m[1]).join('\n')
}
const markup = (text: string) => section(text, 'template') + '\n' + section(text, 'style')
const count = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].length

type Rule = {name: string, advice: string, count: (text: string) => number}

/** no violations now, none allowed (a file listed in EXCEPTIONS is excused, with the reason) */
const STRICT: Rule[] = [
    {
        name: 'a Vuetify 3 typography class',
        advice: 'text-h1..h6, text-subtitle-1/2, text-body-1/2, text-caption and text-overline are not defined in Vuetify 4 and do nothing: use text-display-*, text-headline-*, text-title-*, text-body-{large,medium,small} or text-label-*',
        count: text => count(text, /(?<![\w-])text-(h[1-6]|subtitle-[12]|body-[12]|caption|overline)(?![\w-])/g),
    },
    {
        name: 'the table\'s own footer or items-per-page options',
        advice: 'a list pages with PaginationBar (items per page is a setting), not the table footer',
        count: text => count(section(text, 'template'), /v-data-table-footer|items-per-page-options/g),
    },
    {
        name: 'a button coloured success or error',
        advice: 'use the action-intent tokens save / create / edit / delete / cancel (or primary for an action with no intent of its own, such as Next)',
        count: text => count(section(text, 'template'), /<v-btn[^>]*\bcolor="(?:success|error)"/g),
    },
    {
        name: 'a raw v-pagination',
        advice: 'a list pages with PaginationBar (first, previous, the range, next, last), not numbered pages',
        count: text => count(section(text, 'template'), /<v-pagination/g),
    },
]
const EXCEPTIONS: Record<string, Record<string, string>> = {
    'a raw v-pagination': {'pages/BookViewPage.vue': 'a book: the pages are to be turned, so numbered pages are its metaphor'},
}

/** violations that already exist: each file keeps its number or lowers it */
const RATCHET: Record<string, Rule> = {
    hexColour: {
        name: 'a hex colour',
        advice: 'use a theme token: color="<token>" or rgb(var(--v-theme-<token>)) (see .claude/rules/design-system.md)',
        count: text => count(markup(text), /(?<=[:\s'"(,])#[0-9a-fA-F]{6}\b|(?<=[:\s'"(,])#[0-9a-fA-F]{3}(?![\w-])/g),
    },
    rgbColour: {
        name: 'an rgb() or rgba() colour',
        advice: 'use a theme token: rgb(var(--v-theme-<token>)) (see .claude/rules/design-system.md)',
        count: text => count(markup(text), /\brgba?\(\s*\d/g),
    },
    fontSize: {
        name: 'an ad-hoc font-size',
        advice: 'use a Vuetify text-* class (text-body-medium, text-title-large, ...)',
        count: text => count(section(text, 'style'), /font-size\s*:/g) + count(section(text, 'template'), /style="[^"]*font-size/g),
    },
    windowConfirm: {
        name: 'window.confirm',
        advice: 'ask through ActionConfirmDialog (useDeleteConfirm for a delete), not the browser\'s dialog',
        count: text => count(text, /window\.confirm\(/g),
    },
}

describe('strict conventions', () => {
    for (const rule of STRICT) {
        it(`${rule.name}: none allowed`, () => {
            const found = Object.entries(sources)
                .map(([key, text]) => [relative(key), rule.count(text)] as const)
                .filter(([path, n]) => n > 0 && !(path in (EXCEPTIONS[rule.name] ?? {})))
            expect(found, `${rule.advice}. Found in: ${found.map(([p, n]) => `${p} (${n})`).join(', ')}`).toEqual([])
        })

        it(`${rule.name}: the exceptions are still needed, and have a reason`, () => {
            for (const [path, reason] of Object.entries(EXCEPTIONS[rule.name] ?? {})) {
                const key = Object.keys(sources).find(k => relative(k) === path)
                expect(key, `${path} is gone: remove it from EXCEPTIONS`).toBeDefined()
                expect(rule.count(sources[key!]), `${path} no longer has ${rule.name}: remove it from EXCEPTIONS`).toBeGreaterThan(0)
                expect(reason.length, `${path} is excused without a reason`).toBeGreaterThan(15)
            }
        })
    }
})

const measured: Record<string, Record<string, number>> = {}
for (const [id, rule] of Object.entries(RATCHET)) {
    measured[id] = Object.fromEntries(
        Object.entries(sources).map(([key, text]) => [relative(key), rule.count(text)] as const).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)),
    )
}

if (process.env.UPDATE_CONVENTION_BASELINE) {
    // the tests run from the vue3 folder
    writeFileSync(join(process.cwd(), 'src/__tests__/conventionBaseline.json'), JSON.stringify(measured, null, 2) + '\n')
}

describe('ratcheted conventions: no new violation, and what was fixed stays fixed', () => {
    for (const [id, rule] of Object.entries(RATCHET)) {
        const recorded = (baseline as Record<string, Record<string, number>>)[id] ?? {}

        it(`${rule.name}: no new ones`, () => {
            const worse = Object.entries(measured[id]).filter(([path, n]) => n > (recorded[path] ?? 0))
                .map(([path, n]) => `${path} has ${n}, the baseline allows ${recorded[path] ?? 0}`)
            expect(worse, `${rule.advice}.`).toEqual([])
        })

        it(`${rule.name}: the baseline is not higher than the code (lower it when you fix one)`, () => {
            const better = Object.entries(recorded).filter(([path, n]) => (measured[id][path] ?? 0) < n)
                .map(([path, n]) => `${path} has ${measured[id][path] ?? 0}, the baseline says ${n}`)
            expect(better, 'run UPDATE_CONVENTION_BASELINE=1 yarn test conventions, and commit conventionBaseline.json').toEqual([])
        })
    }
})
