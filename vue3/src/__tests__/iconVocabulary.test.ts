/**
 * One icon per concept: where the app has a named icon for an action (edit, delete, create, close, save, copy, drag, menu), a screen uses
 * that name ($edit ...), not the glyph itself, so changing what "edit" looks like changes it everywhere, and the same action never
 * shows two different pencils. A glyph that only looks like an action but means something else (a failed item's cross, a +1 button) is
 * listed with the reason. Decided 2026-12-11: pencil for edit, one create icon ($add is $create).
 */
import {describe, expect, it} from 'vitest'

const sources = {
    ...import.meta.glob(['../**/*.vue', '!../__tests__/**'], {query: '?raw', import: 'default', eager: true}),
    ...import.meta.glob(['../**/*.ts', '!../__tests__/**', '!../openapi/**', '!../**/*.d.ts'], {query: '?raw', import: 'default', eager: true}),
} as Record<string, string>
const relative = (key: string) => key.replace(/^\.\.\//, '')

/** the glyph of each named icon, and the other glyphs that mean the same thing */
const ALIASED: Record<string, RegExp> = {
    '$edit': /\bfa-(pen|pencil|pencil-alt|pen-to-square)(?![\w-])/g,
    '$delete': /\bfa-(trash|trash-can|trash-alt)(?![\w-])/g,
    '$create': /\bfa-(plus|plus-circle|circle-plus)(?![\w-])/g,
    '$close': /\bfa-(xmark|times)(?![\w-])/g,
    '$save': /\bfa-(floppy-disk|save)(?![\w-])/g,
    '$copy': /\bfa-copy(?![\w-])/g,
    '$dragHandle': /\bfa-grip-vertical(?![\w-])/g,
    '$menu': /\bfa-(ellipsis-v|ellipsis-vertical)(?![\w-])/g,
}

/** files where the glyph is not that action, with the reason */
const EXCEPTIONS: Record<string, string> = {
    'vuetify.ts': 'it is where the names are defined',
    'components/dialogs/BatchDeleteDialog.vue': 'the cross marks an item that failed, not a close button',
    'components/dialogs/ModelMergeDialog.vue': 'the cross marks an item that failed, not a close button',
    'pages/PropertyEditorPage.vue': 'the cross marks a missing FDC link, not a close button',
    'components/inputs/ScalableNumberInput.vue': 'the cross is the multiplication sign of the scale control (÷ and ×), not a close button',
    'components/display/StepView.vue': 'the cross is the unchecked state of the step\'s toggle, next to its check mark, not a close button',
    'components/display/Timer.vue': 'the plus is "add a minute" to a running timer, not creating something',
}

const files = Object.entries(sources).map(([key, text]) => [relative(key), text] as const)

describe('icon vocabulary', () => {
    for (const [alias, glyphs] of Object.entries(ALIASED)) {
        it(`uses ${alias}, not its glyph`, () => {
            const raw = files.filter(([path, text]) => !(path in EXCEPTIONS) && text.match(glyphs)).map(([path]) => path)
            expect(raw, `use ${alias} (an icon name works in icon=, prepend-icon= and <v-icon>), or list the file in EXCEPTIONS with the reason`).toEqual([])
        })
    }

    it('has one create icon: $add is $create', () => {
        const add = files.filter(([path, text]) => !(path in EXCEPTIONS) && /\$add(?![\w-])/.test(text)).map(([path]) => path)
        expect(add, 'use $create').toEqual([])
        expect(sources['../vuetify.ts']).not.toMatch(/^\s+add:/m)
    })

    it.each(Object.keys(EXCEPTIONS))('%s is still excused for a reason', path => {
        const file = files.find(([p]) => p === path)
        expect(file, `${path} does not exist: remove it from EXCEPTIONS`).toBeDefined()
        const glyphs = [...Object.values(ALIASED), /\$add(?![\w-])/]
        expect(glyphs.filter(glyph => file![1].match(glyph)).length, `${path} no longer has a glyph to excuse: remove it from EXCEPTIONS`).toBeGreaterThan(0)
        expect(EXCEPTIONS[path].length, `${path} is excused without a reason`).toBeGreaterThan(15)
    })
})
