// @vitest-environment node
import {describe, it, expect} from 'vitest'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {aliases as vuetifyFaAliases} from 'vuetify/iconsets/fa'
import en from '@/locales/en.json'
import {vuetifyOptions} from '@/vuetify'

// The calendar dialog showed the raw key "Calendar_URL" as its field label (no locale has it) and logged
// `Could not find aliased icon "$download"` for its Download button. Guard that it only references keys and icon aliases that resolve.
const source = readFileSync(resolve(__dirname, '../../../components/dialogs/MealPlanIcalDialog.vue'), 'utf-8')

describe('MealPlanIcalDialog', () => {
    it('references only existing en locale keys', () => {
        const keys = [...source.matchAll(/\$t\(['"]([^'"]+)['"]\)/g)].map(m => m[1])
        const missing = keys.filter(k => !(k in (en as Record<string, unknown>)))
        expect(keys.length).toBeGreaterThan(0)
        expect(missing, `missing en keys: ${missing.join(', ')}`).toEqual([])
    })

    // "Calendar" is also the meal plan's view toggle, so the feed link is named for what it is: a calendar feed to subscribe to.
    // The row that opens the dialog is the drawer's (it owns what opens the dialog); the dialog only has the title.
    it('labels the drawer row that opens it and its own title "Calendar feed", not "Calendar"', () => {
        const keysOf = (text: string) => [...text.matchAll(/\$t\(['"]([^'"]+)['"]\)/g)].map(m => m[1])
        const drawer = readFileSync(resolve(__dirname, '../../../components/display/MealPlanSettingsDrawer.vue'), 'utf-8')
        expect(keysOf(drawer).filter(k => k === 'CalendarFeed')).toHaveLength(1)
        expect(keysOf(source).filter(k => k === 'CalendarFeed')).toHaveLength(1)
        expect(keysOf(source)).not.toContain('Calendar')
        expect((en as Record<string, string>).CalendarFeed).toBe('Calendar feed')
    })

    it('explains the feed in correctly spelled English', () => {
        const help = (en as Record<string, string>).CalendarIcsHelp
        expect(help).not.toMatch(/syncronize/i)
        expect(help).toBe('Use the following URL to synchronize your meal plan with your calendar.')
    })

    it('uses only defined icon aliases', () => {
        const defined = new Set([...Object.keys(vuetifyFaAliases), ...Object.keys(vuetifyOptions.icons.aliases)])
        const used = [...source.matchAll(/icon[\w-]*="\$(\w+)"/g)].map(m => m[1])
        const undefinedAliases = used.filter(a => !defined.has(a))
        expect(used.length).toBeGreaterThan(0)
        expect(undefinedAliases, `undefined icon aliases: ${undefinedAliases.join(', ')}`).toEqual([])
    })
})
