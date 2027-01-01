/**
 * The design-system conventions that can be checked in the sources: no file breaks them, except those listed in EXCEPTIONS with the reason
 * (decided 2026-12-09: the existing variations were fixed, not baselined, so a new one fails the test that adds it).
 *
 * The checks are heuristics over the text of the components (the template and the styles, not the script, where a colour swatch array is data),
 * not a parser. An exception that is no longer needed, or has no reason, fails too.
 */
import {describe, expect, it} from 'vitest'
import {aliases as vuetifyFaAliases} from 'vuetify/iconsets/fa'
import {vuetifyOptions} from '@/vuetify'

const ICON_ALIASES = new Set([...Object.keys(vuetifyFaAliases), ...Object.keys(vuetifyOptions.icons.aliases)])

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

type Rule = {name: string, advice: string, count: (text: string) => number, /** only the files whose path matches */ files?: RegExp}

/** no violations now, none allowed (a file listed in EXCEPTIONS is excused, with the reason) */
const STRICT: Rule[] = [
    {
        name: 'an icon alias that is not defined',
        advice: 'Vuetify draws nothing for an unknown $alias and logs "Could not find aliased icon": use one defined in vuetify.ts or by the Font Awesome set',
        count: text => [...section(text, 'template').matchAll(/icon[\w-]*="\$(\w+)"/g)].filter(m => !ICON_ALIASES.has(m[1]!)).length,
    },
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
        name: 'a hex colour',
        advice: 'use a theme token: color="<token>" or rgb(var(--v-theme-<token>)) (see .claude/rules/design-system.md)',
        // a colour swatch list is data, not styling
        count: text => count(markup(text).replace(/:?swatches="[^"]*"/g, ''), /(?<=[:\s'"(,])#[0-9a-fA-F]{6}\b|(?<=[:\s'"(,])#[0-9a-fA-F]{3}(?![\w-])/g),
    },
    {
        name: 'an rgb() or rgba() colour',
        advice: 'use a theme token: rgba(var(--v-theme-<token>), <alpha>) (a shadow or scrim: rgba(var(--v-shadow-color), <alpha>))',
        count: text => count(markup(text), /\brgba?\(\s*\d/g),
    },
    {
        name: 'an ad-hoc font-size',
        advice: 'use a Vuetify text-* class (text-body-medium, text-title-large, ...); for a Vuetify icon, --v-icon-size-multiplier',
        count: text => count(section(text, 'style'), /font-size\s*:(?!\s*(?:inherit|unset|initial))/g) + count(section(text, 'template'), /style="[^"]*font-size/g),
    },
    {
        name: 'window.confirm',
        advice: 'ask through ActionConfirmDialog (useDeleteConfirm for a delete), not the browser\'s dialog',
        count: text => count(text, /window\.confirm\(/g),
    },
    {
        name: 'a Cancel button in a dialog shell',
        advice: 'the shell draws the dismiss button (Cancel or Close, see DialogShell dismiss): do not write one beside the action (a dialog whose own button has to do more than close sets dismiss="none"); a confirmation (ActionConfirmDialog) and an inline edit mode, which have no header close, keep theirs',
        count: text => (section(text, 'template').includes('<dialog-shell') ? count(section(text, 'template'), /\bt\('Cancel'\)/g) : 0),
    },
    {
        name: 'a field with its own style',
        advice: 'every field is the app\'s filled field (set once in vuetify.ts): do not give one a variant, bg-color or flat of its own',
        count: text => count(section(text, 'template').replace(/<!--[\s\S]*?-->/g, ''),
            /<(?:v-text-field|v-select|v-autocomplete|v-combobox|v-textarea|v-number-input|v-file-input|v-date-input|model-select|ModelSelect)\b(?:"[^"]*"|[^>"])*?(?<![\w-]):?(?:variant|bg-color|flat)(?=[\s=/>])/g),
    },
    {
        name: 'a page head inside the page column',
        advice: 'the head is a band across the screen: put <page-header> before the page\'s <v-container>, not in it',
        count: text => {
            const template = section(text, 'template')
            const head = template.indexOf('<page-header')
            const column = template.indexOf('<v-container')
            return head >= 0 && column >= 0 && column < head ? 1 : 0
        },
    },
    {
        name: 'an editor that wraps its own form',
        advice: 'ModelEditorBase puts the editor\'s fields in the card body, in a form disabled while it loads: give it only the fields (a tabbed editor fills the body slot)',
        files: /^components\/model_editors\/(?!ModelEditorBase)/,
        count: text => count(section(text, 'template'), /<v-card-text>\s*<v-form\b/g),
    },
    {
        name: 'a tab strip written by hand',
        advice: 'use <tab-strip>: the tabs share the width, are disabled while loading, and fade at the side with more tabs',
        files: /^(?!components\/common\/TabStrip)/,
        count: text => count(section(text, 'template'), /<v-tabs(?![\w-])/g),
    },
    {
        name: 'a page container with a width of its own',
        advice: 'every page is the same width: use the app\'s <v-container> (its max width is set once in vuetify.ts); a page that must differ is listed with the reason',
        files: /^pages\//,
        count: text => count(section(text, 'template'), /<v-container\b[^>]*(?:\bfluid\b|max-width|[\s"';]width\s*:)/g),
    },
    {
        name: 'a settings section with a Save button of its own',
        advice: 'a settings section saves through <settings-save-bar :dirty="..." @save="...">: it is disabled until something changed and asks before the page is left',
        files: /^components\/settings\/(?!SettingsSaveBar)/,
        count: text => count(section(text, 'template'), /\$t\('Save'\)/g),
    },
    {
        name: 'a menu item that deletes and is not red',
        advice: 'a destructive menu item is red: give the <v-list-item> class="text-error" (the ActionMenu does the same for isDanger)',
        count: text => [...section(text, 'template').matchAll(/<v-list-item\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)]
            .filter(m => /(?<![\w-])prepend-icon="\$delete"/.test(m[1]!) && !/text-error|color="error"/.test(m[1]!)).length,
    },
    {
        name: 'a class of a colour name that is gone',
        advice: 'the theme has no save/create/edit/delete/cancel colours (decided 2026-12-11): use the colour of the meaning, text-error, bg-success, ...',
        count: text => count(markup(text), /(?<![\w-])(?:text|bg|border)-(?:save|create|edit|delete|cancel)(?![\w-])/g),
    },
    {
        name: 'an icon-only button without a name',
        advice: 'a button that is only an icon has no text for a screen reader or a hover: an aria-label shows nothing on hover, so give it :title as well (use $t(...), an existing key such as Close, Edit, Delete, Add)',
        count: text => [...section(text, 'template').matchAll(/<v-btn\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)]
            .filter(m => /(?<![\w-]):?icon=/.test(m[1]!) && !/(?<![\w-]):?title=/.test(m[1]!)).length,
    },
    {
        name: 'a loading spinner written by hand in a block',
        advice: 'a screen that is loading, empty, failed or not found says so with <state-block> (state, message, and the way out in its slot), not its own centred spinner or message',
        count: text => count(section(text, 'template'), /(?:text-center|justify-center)[^>]*>\s*<v-progress-circular/g),
    },
    {
        name: 'a raw v-pagination',
        advice: 'a list pages with PaginationBar (first, previous, the range, next, last), not numbered pages',
        count: text => count(section(text, 'template'), /<v-pagination/g),
    },
    {
        name: 'a theme token used as a colour without rgb()',
        advice: 'a theme token is an "r,g,b" triple, so var(--v-theme-<token>) on its own is not a colour and does nothing: write rgb(var(--v-theme-<token>))',
        count: text => count(markup(text), /(?<!rgba?\(\s*)var\(\s*--v-theme-/g),
    },
    {
        name: 'an icon alias as the class of an <i>',
        advice: 'a $alias resolves only inside v-icon (or an icon prop), so <i class="$edit"> draws nothing: write <v-icon icon="$edit"></v-icon>',
        count: text => count(section(text, 'template'), /<i\b[^>]*?(?<![\w:-])class="[^"]*\$\w/g),
    },
    {
        name: 'an unscoped style block',
        advice: 'a <style> without scoped applies to the whole app: write <style scoped> (with :deep() to reach into a child)',
        count: text => count(text, /^<style(?![^>]*\bscoped\b)[^>]*>/gm),
    },
]
const VENDORED_MARKDOWN = 'a vendored copy of the GitHub markdown stylesheet (its own colours and sizes), not first-party styling'
const DARK_OVERRIDES = 'the dark-theme overrides of third-party widgets, which the design rules put in Tandoor.vue'
const CALENDAR_THEME = 'the theme stylesheet of the calendar widget'
const EXCEPTIONS: Record<string, Record<string, string>> = {
    // the five blocks that were unscoped when the rule was written (2026-12-31): take one out when it is scoped, add none
    'an unscoped style block': {
        'apps/tandoor/Tandoor.vue': 'app-wide rules in the app shell: root variables, html, and the dark overrides of third-party widgets',
        'components/display/Instructions.vue': 'LEAK (audit c1364): p, ol, ul, li and blockquote are styled app-wide; to be scoped with :deep()',
        'components/display/RecipeCard.vue': 'its one rule starts at a class the search page puts on the wrapper around the card',
        'components/display/ShoppingLineItem.vue': 'NOT CHECKED: unscoped when the rule was written, class names of its own',
        'components/inputs/LanguageSelect.vue': 'NOT CHECKED: reaches into Vuetify field parts under .language-select; :deep() would do',
    },
    'an icon-only button without a name': {
        'components/buttons/AiActionButton.vue': 'a wrapper that passes its props to the button: its callers give the text (none uses the icon prop), so there is no icon-only AI button',
    },
    'a loading spinner written by hand in a block': {
        'components/common/StateBlock.vue': 'it is the one place that draws the centred loading state',
    },
    'a page container with a width of its own': {
        'pages/MealPlanPage.vue': 'the calendar uses the whole screen: it is a grid, not a column of content',
    },
    'a field with its own style': {
        'components/inputs/GlobalSearchDialog.vue': 'the one field of the pop-up search, which stands alone over the page',
        'components/dialogs/UseUpDialog.vue': 'a field inside a table row, which must not draw a box of its own',
        'components/inputs/ModelSelect.vue': 'passes on its own variant option, which no screen sets (this rule fails one that does)',
    },
    'a Cancel button in a dialog shell': {'pages/SearchPage.vue': 'the Cancel of the saved-search edit mode, which is inline on the page, not a dialog (the page also hosts dialogs)'},
    'a hex colour': {
        'components/inputs/StepMarkdownEditor.vue': VENDORED_MARKDOWN,
        'apps/tandoor/Tandoor.vue': DARK_OVERRIDES,
        'components/display/MealPlanView.vue': CALENDAR_THEME,
    },
    'an rgb() or rgba() colour': {
        'components/inputs/StepMarkdownEditor.vue': VENDORED_MARKDOWN,
        'apps/tandoor/Tandoor.vue': DARK_OVERRIDES,
        'components/display/MealPlanView.vue': CALENDAR_THEME,
    },
    'an ad-hoc font-size': {
        'components/inputs/StepMarkdownEditor.vue': VENDORED_MARKDOWN,
        'components/display/MealPlanView.vue': CALENDAR_THEME,
    },
}

/** how many an excused file had; for a rule not listed here an exception excuses its whole file */
const COUNTS: Record<string, Record<string, number>> = {
    'an unscoped style block': {
        'apps/tandoor/Tandoor.vue': 1,
        'components/display/Instructions.vue': 1,
        'components/display/RecipeCard.vue': 1,
        'components/display/ShoppingLineItem.vue': 1,
        'components/inputs/LanguageSelect.vue': 1,
    },
}
const excused = (rule: string, path: string, found: number) => path in (EXCEPTIONS[rule] ?? {}) && found <= (COUNTS[rule]?.[path] ?? Infinity)

/**
 * A violation of each rule and how often the rule counts it, and the nearest text that keeps the convention: a rule whose pattern stops
 * matching would otherwise pass for ever. `path` is a file the rule has to look at, `ignored` one it leaves alone.
 */
const tpl = (body: string) => `<template>${body}</template>`
const style = (body: string) => `<style scoped>${body}</style>`
type Fixture = {bad: string, found: number, good: string, path?: string, ignored?: string}
const FIXTURES: Record<string, Fixture> = {
    'an icon alias that is not defined': {
        bad: tpl('<v-icon icon="$nope"></v-icon><v-btn prepend-icon="$alsoNope" title="x"></v-btn>'), found: 2,
        good: tpl('<v-icon icon="$edit"></v-icon><v-btn prepend-icon="$download" append-icon="$next">x</v-btn><v-icon icon="fa-solid fa-nope"></v-icon>'),
    },
    'a Vuetify 3 typography class': {
        bad: tpl('<p class="text-h1 text-h6 text-subtitle-2 text-body-1 text-caption text-overline"></p>'), found: 6,
        good: tpl('<p class="text-body-large text-title-large my-text-h1 text-h7"></p>'),
    },
    'the table\'s own footer or items-per-page options': {
        bad: tpl('<v-data-table-footer></v-data-table-footer><v-data-table :items-per-page-options="o"></v-data-table>'), found: 3,
        good: tpl('<pagination-bar :items-per-page="n"></pagination-bar>'),
    },
    'a hex colour': {
        bad: tpl('<v-icon color="#ff0000"></v-icon>') + style('a { color: #abc; }'), found: 2,
        good: tpl('<v-color-picker :swatches="[[\'#ff0000\']]"></v-color-picker><a href="#top">#123</a>') + '<script>const c = \'#ff0000\'</script>',
    },
    'an rgb() or rgba() colour': {
        bad: tpl('<div style="color: rgb(1, 2, 3)"></div>') + style('a { color: rgba( 0,0,0,.5); }'), found: 2,
        good: style('a { color: rgba(var(--v-theme-primary), .5); }'),
    },
    'an ad-hoc font-size': {
        bad: tpl('<span style="font-size: 9px"></span>') + style('a { font-size: 12px; }'), found: 2,
        good: style('a { font-size: inherit; } b { font-size:unset; }') + tpl('<span class="text-body-large"></span>'),
    },
    'window.confirm': {bad: '<script>if (window.confirm(\'x\')) go()</script>', found: 1, good: '<script>confirm()</script>'},
    'a Cancel button in a dialog shell': {
        bad: tpl('<dialog-shell><v-btn>{{ t(\'Cancel\') }}</v-btn><v-btn>{{ $t(\'Cancel\') }}</v-btn></dialog-shell>'), found: 2,
        good: tpl('<v-dialog><v-btn>{{ $t(\'Cancel\') }}</v-btn></v-dialog>'),
    },
    'a field with its own style': {
        bad: tpl('<v-text-field variant="outlined"></v-text-field><v-select :flat="x"></v-select><model-select bg-color="red"></model-select><v-number-input :disabled="a > 1" flat></v-number-input>'), found: 4,
        good: tpl('<v-btn variant="tonal"></v-btn><v-text-field data-variant="x" hide-details></v-text-field><!-- <v-select variant="plain"> -->'),
    },
    'a page head inside the page column': {
        bad: tpl('<v-container><page-header></page-header></v-container>'), found: 1,
        good: tpl('<page-header></page-header><v-container></v-container>'),
    },
    'an editor that wraps its own form': {
        bad: tpl('<v-card-text>\n    <v-form></v-form></v-card-text>'), found: 1,
        good: tpl('<v-card-text><v-text-field></v-text-field></v-card-text>'),
        path: 'components/model_editors/FoodEditor.vue', ignored: 'components/model_editors/ModelEditorBase.vue',
    },
    'a tab strip written by hand': {
        bad: tpl('<v-tabs v-model="tab"></v-tabs>'), found: 1,
        good: tpl('<tab-strip><v-tabs-window></v-tabs-window></tab-strip>'),
        path: 'pages/SearchPage.vue', ignored: 'components/common/TabStrip.vue',
    },
    'a page container with a width of its own': {
        bad: tpl('<v-container fluid></v-container><v-container max-width="1"></v-container><v-container style="width: 1px"></v-container>'), found: 3,
        good: tpl('<v-container class="pa-0"></v-container>'),
        path: 'pages/SearchPage.vue', ignored: 'components/common/TabStrip.vue',
    },
    'a settings section with a Save button of its own': {
        bad: tpl('<v-btn>{{ $t(\'Save\') }}</v-btn>'), found: 1,
        good: tpl('<settings-save-bar @save="save"></settings-save-bar>'),
        path: 'components/settings/ExportDataSettings.vue', ignored: 'components/settings/SettingsSaveBar.vue',
    },
    'a menu item that deletes and is not red': {
        bad: tpl('<v-list-item prepend-icon="$delete" @click="a > b"></v-list-item>'), found: 1,
        good: tpl('<v-list-item prepend-icon="$delete" class="text-error"></v-list-item><v-list-item prepend-icon="$delete" color="error"></v-list-item><v-list-item prepend-icon="$edit"></v-list-item>'),
    },
    'a class of a colour name that is gone': {
        bad: tpl('<p class="text-save bg-create border-edit text-delete bg-cancel"></p>'), found: 5,
        good: tpl('<p class="text-error bg-success text-edited"></p>'),
    },
    'an icon-only button without a name': {
        bad: tpl('<v-btn icon="$edit"></v-btn><v-btn :icon="x" :disabled="a > 1" aria-label="y"></v-btn>'), found: 2,
        good: tpl('<v-btn icon="$edit" title="Edit"></v-btn><v-btn :icon="x" :title="y"></v-btn><v-btn prepend-icon="$edit">Edit</v-btn>'),
    },
    'a loading spinner written by hand in a block': {
        bad: tpl('<div class="text-center"><v-progress-circular></v-progress-circular></div><v-row class="justify-center"> <v-progress-circular/></v-row>'), found: 2,
        good: tpl('<v-btn><v-progress-circular></v-progress-circular></v-btn>'),
    },
    'a raw v-pagination': {bad: tpl('<v-pagination :length="3"></v-pagination>'), found: 1, good: tpl('<pagination-bar></pagination-bar>')},
    'a theme token used as a colour without rgb()': {
        bad: tpl('<div style="color: var(--v-theme-warning)"></div>') + style('a { border-color: var( --v-theme-primary); }'), found: 2,
        good: tpl('<div style="color: rgb(var(--v-theme-warning))"></div>') + style('a { color: rgba(var(--v-theme-primary), .5); b: var(--v-shadow-color); }'),
    },
    'an icon alias as the class of an <i>': {
        bad: tpl('<i class="$create"></i><i @click="go" class="me-1 $edit"></i>'), found: 2,
        good: tpl('<v-icon icon="$create"></v-icon><i class="fa-solid fa-minus"></i><i :class="`fa ${icon}`"></i>'),
    },
    'an unscoped style block': {
        bad: '<style>\na {}\n</style>\n<style lang="scss">\n</style>', found: 2,
        good: style('a {}') + '\n<style lang="scss" scoped>\n</style>',
    },
}

describe('each convention rule', () => {
    it('has a fixture, and no fixture or exception is under a name no rule has', () => {
        const names = STRICT.map(rule => rule.name)
        expect(Object.keys(FIXTURES).sort()).toEqual([...names].sort())
        expect(Object.keys(EXCEPTIONS).filter(name => !names.includes(name))).toEqual([])
    })

    it.each(STRICT.map(rule => [rule.name, rule] as const))('fires on %s, and not on text that keeps it', (name, rule) => {
        const {bad, found, good, path, ignored} = FIXTURES[name]!
        expect(rule.count(bad)).toBe(found)
        expect(rule.count(good)).toBe(0)
        expect(rule.files === undefined, 'a rule limited to some files says which in its fixture').toBe(path === undefined)
        if (!rule.files) return
        expect(rule.files.test(path!)).toBe(true)
        expect(rule.files.test(ignored!)).toBe(false)
        expect(Object.keys(sources).map(relative)).toContain(path)
    })
})

describe('a counted exception', () => {
    it('excuses as many blocks as the file had, not a second one', () => {
        const rule = 'an unscoped style block'
        expect(excused(rule, 'components/display/RecipeCard.vue', 1)).toBe(true)
        expect(excused(rule, 'components/display/RecipeCard.vue', 2)).toBe(false)
        expect(excused(rule, 'components/display/PluralName.vue', 1)).toBe(false)
    })
})

describe('strict conventions', () => {
    for (const rule of STRICT) {
        it(`${rule.name}: none allowed`, () => {
            const found = Object.entries(sources)
                .filter(([key]) => !rule.files || rule.files.test(relative(key)))
                .map(([key, text]) => [relative(key), rule.count(text)] as const)
                .filter(([path, n]) => n > 0 && !excused(rule.name, path, n))
            expect(found, `${rule.advice}. Found in: ${found.map(([p, n]) => `${p} (${n})`).join(', ')}`).toEqual([])
        })

        // only a rule with exceptions has something to check here: a test over none could not fail
        if (!EXCEPTIONS[rule.name]) continue

        it(`${rule.name}: the exceptions are still needed, and have a reason`, () => {
            for (const [path, reason] of Object.entries(EXCEPTIONS[rule.name] ?? {})) {
                const key = Object.keys(sources).find(k => relative(k) === path)
                expect(key, `${path} is gone: remove it from EXCEPTIONS`).toBeDefined()
                expect(rule.count(sources[key!]), `${path} no longer has ${rule.name}: remove it from EXCEPTIONS`).toBeGreaterThan(0)
                expect(reason.length, `${path} is excused without a reason`).toBeGreaterThan(15)
                const allowed = COUNTS[rule.name]?.[path]
                if (COUNTS[rule.name]) expect(rule.count(sources[key!]), `${path}: lower its number in COUNTS`).toBe(allowed)
            }
        })
    }
})
