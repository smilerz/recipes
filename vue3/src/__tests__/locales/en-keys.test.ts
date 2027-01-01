// @vitest-environment node
import {describe, it, expect} from 'vitest'
import {readdirSync, readFileSync} from 'node:fs'
import {join, relative, resolve} from 'node:path'
import en from '@/locales/en.json'

// A $t('Key') / t('Key') call whose key has no entry in en.json makes vue-i18n log "Not found 'Key' key" and show the raw key instead of
// text. This scans every literal call in the app, and every key a model, list or filter definition names for a later t() call (labelKey,
// localizationKey, ...). Keys put together at runtime, such as t(categoryLabel(cat)), cannot be checked this way.
const SRC = resolve(__dirname, '../..')
const SKIPPED_DIRS = new Set(['__tests__', 'openapi', 'locales', 'node_modules'])
const T_CALL = /(?<![\w.])(?:\$t|t)\(\s*['"]([^'"]+)['"]/g
// the same call on the i18n object, as code outside a component writes it
const GLOBAL_T_CALL = /(?<![\w.])i18n\.(?:global\.)?t\(\s*['"]([^'"]+)['"]/g

// a key named in a definition, to be translated where it is shown
const NAMED_KEY = /(?<![\w.])(?:labelKey|localizationKey|localizationKeyDescription|titleKey|selectPlaceholder)\s*:\s*['"]([^'"]+)['"]/g

function sourceFiles(dir: string): string[] {
    return readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : sourceFiles(path)
        return /\.(vue|ts)$/.test(entry.name) ? [path] : []
    })
}

describe('English locale', () => {
    it('has an entry for every literal translation key used in the app', () => {
        const keys = en as Record<string, unknown>
        const missing: string[] = []
        const files = sourceFiles(SRC)
        expect(files.length, 'no source files found').toBeGreaterThan(100)
        for (const file of files) {
            readFileSync(file, 'utf-8').split('\n').forEach((line, i) => {
                for (const match of [...line.matchAll(T_CALL), ...line.matchAll(GLOBAL_T_CALL), ...line.matchAll(NAMED_KEY)]) {
                    if (!(match[1] in keys)) missing.push(`${match[1]}  (${relative(SRC, file)}:${i + 1})`)
                }
            })
        }
        expect(missing, `keys used but missing from en.json:\n${missing.join('\n')}`).toEqual([])
    })
})
