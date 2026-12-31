// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '@/locales/en.json'

// D168/D169: the meal-plan and shopping settings rendered a Household help alert
// with $t('HouseholdSettingsHelp'), a key that doesn't exist in en.json, so the
// raw key leaked into the UI. Guard that these components reference only keys
// that resolve, so an i18n leak can't silently reappear.
const COMPONENTS = ['MealPlanSettings.vue', 'ShoppingSettings.vue']
const enKeys = en as Record<string, unknown>

describe('settings i18n — help-alert keys resolve', () => {
    it.each(COMPONENTS)('%s references only existing en locale keys', (file) => {
        const src = readFileSync(resolve(__dirname, `../../../components/settings/${file}`), 'utf-8')
        const keys = [...src.matchAll(/\$t\(['"]([^'"]+)['"]\)/g)].map(m => m[1])
        const missing = keys.filter(k => !(k in enKeys))
        expect(missing, `missing en keys in ${file}: ${missing.join(', ')}`).toEqual([])
    })
})

// every settings component: $t() in the template and t() in the script, with any of the three quotes,
// plus the labels kept as data and turned into text later
describe('settings i18n — every literal key resolves', () => {
    const dir = resolve(__dirname, '../../../components/settings')
    const files = readdirSync(dir).filter(f => f.endsWith('.vue'))
    const keysOf = (src: string) => [
        ...[...src.matchAll(/(?<![\w.])\$?t\(\s*(['"`])((?:(?!\1)[^$\n])+)\1\s*[,)]/g)].map(m => m[2]),
        ...[...src.matchAll(/\blabel: '([A-Za-z0-9_]+)'/g)].map(m => m[1]).filter(k => !/^\d+$/.test(k)),
    ]

    it('looks at more than the two components above', () => {
        expect(files).toEqual(expect.arrayContaining(['StartPageSettings.vue', 'CosmeticSettings.vue', 'ApiSettings.vue']))
        expect(keysOf("t('a') $t(`b`) $t(\"c\", {n}) const x = {label: 'd'}")).toEqual(['a', 'b', 'c', 'd'])
    })

    it.each(files)('%s', (file) => {
        const missing = keysOf(readFileSync(resolve(dir, file), 'utf-8')).filter(k => !(k in enKeys))
        expect(missing, `missing en keys in ${file}: ${missing.join(', ')}`).toEqual([])
    })
})
