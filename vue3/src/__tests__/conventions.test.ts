/**
 * The design-system conventions that can be checked in the sources: no file breaks them, except those listed in EXCEPTIONS with the reason
 * (decided 2026-12-09: the existing variations were fixed, not baselined, so a new one fails the test that adds it).
 *
 * The checks are heuristics over the text of the components (the template and the styles, not the script, where a colour swatch array is data),
 * not a parser. An exception that is no longer needed, or has no reason, fails too.
 */
import {describe, expect, it} from 'vitest'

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
        name: 'a tab strip written by hand in an editor',
        advice: 'use <editor-tabs>: the tabs share the width and are disabled while the editor loads',
        files: /^(components\/model_editors\/|pages\/ModelDeletePage)/,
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
]
const VENDORED_MARKDOWN = 'a vendored copy of the GitHub markdown stylesheet (its own colours and sizes), not first-party styling'
const DARK_OVERRIDES = 'the dark-theme overrides of third-party widgets, which the design rules put in Tandoor.vue'
const CALENDAR_THEME = 'the theme stylesheet of the calendar widget'
const EXCEPTIONS: Record<string, Record<string, string>> = {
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
    'a raw v-pagination': {'pages/BookViewPage.vue': 'a book: the pages are to be turned, so numbered pages are its metaphor'},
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

describe('strict conventions', () => {
    for (const rule of STRICT) {
        it(`${rule.name}: none allowed`, () => {
            const found = Object.entries(sources)
                .filter(([key]) => !rule.files || rule.files.test(relative(key)))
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
