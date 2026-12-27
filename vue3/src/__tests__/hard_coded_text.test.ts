/**
 * Text a person reads is written as a translation key ($t('Name')), never as English in a template: text between tags, and the
 * label, title, placeholder, aria-label, hint, text, subtitle, description and alt attributes written without a binding.
 *
 * A file that has some today is listed in EXCEPTIONS with the reason; it fails when it is fixed and still listed, so the list can only
 * shrink. Text that is not language (an icon name between <v-icon> tags, a product or file-type name, a unit) is listed too, with that reason.
 * The check reads the template as text, not as a parse tree: it is a heuristic, like conventions.test.ts.
 */
import {describe, expect, it} from 'vitest'

const sources = import.meta.glob(['../**/*.vue', '!../__tests__/**'], {query: '?raw', import: 'default', eager: true}) as Record<string, string>
const relative = (key: string) => key.replace(/^\.\.\//, '')

const TAG = /<\/?[A-Za-z][\w.-]*(?:"[^"]*"|'[^']*'|[^>"'])*>/g
const TEXT_ATTRIBUTE = /(?<![\w:.@#-])(?:label|title|placeholder|aria-label|hint|text|subtitle|description|alt)="([^"]*[A-Za-z]{2,}[^"]*)"/g
const ICON_NAME = /^(?:\$\w+|(?:fa-[\w-]+\s*)+)$/

const templateOf = (text: string): string => {
    const start = text.indexOf('<template>')
    const end = text.lastIndexOf('</template>')
    return start >= 0 && end > start ? text.slice(start, end).replace(/<!--[\s\S]*?-->/g, '') : ''
}

/** the text written between tags (not interpolations, not icon names) */
export const textNodes = (text: string): string[] =>
    templateOf(text)
        .replace(/\{\{[\s\S]*?\}\}/g, ' ')
        .replace(TAG, '\x00')
        .split('\x00')
        .map(node => node.replace(/&\w+;/g, ' ').replace(/\s+/g, ' ').trim())
        .filter(node => /[A-Za-z]{2,}/.test(node) && !ICON_NAME.test(node))

/** the attributes above written as plain text rather than bound to a translation */
export const textAttributes = (text: string): string[] =>
    [...templateOf(text).matchAll(TAG)].flatMap(tag => [...tag[0].matchAll(TEXT_ATTRIBUTE)].map(attribute => attribute[0]))

const hardCoded = (text: string): number => textNodes(text).length + textAttributes(text).length

const UNTRANSLATED = 'English that was never made a translation key; move it into en.json'
const NOT_LANGUAGE = 'a name, abbreviation, unit or code sample that is the same in every language, not text to translate'

const EXCEPTIONS: Record<string, string> = {
    'apps/tandoor/Tandoor.vue': NOT_LANGUAGE + ' (the product name)',
    'components/dialogs/ApiTokenHelpDialog.vue': NOT_LANGUAGE + ' (an Authorization header and a curl command)',
    'components/dialogs/AutoPlanDialog.vue': UNTRANSLATED + ' (AND and OR)',
    'components/dialogs/ImportTandoorDialog.vue': NOT_LANGUAGE + ' (the address tandoor.dev)',
    'components/dialogs/MessageListDialog.vue': UNTRANSLATED + ' (a Filter label and a Search label)',
    'components/display/HelpView.vue': UNTRANSLATED + ': the 75 paragraphs and headings of the help page, to be translated as a batch',
    'components/display/RecipeView.vue': UNTRANSLATED + ' (the unit min)',
    'components/display/ShoppingListView.vue': UNTRANSLATED + ' (the New Input switch, and the debug panel and its Show Debug Info switch, which only show when the server runs in debug mode)',
    'components/display/SpaceLimitsInfo.vue': NOT_LANGUAGE + ' (MB)',
    'components/display/ThankYouNote.vue': NOT_LANGUAGE + ' (GitHub Sponsors)',
    'components/inputs/GlobalSearchDialog.vue': UNTRANSLATED + ' (the Search placeholder and the esc key hint)',
    'components/model_editors/AccessTokenEditor.vue': UNTRANSLATED + ' (the Token label)',
    'components/model_editors/AiProviderEditor.vue': NOT_LANGUAGE + ' (LiteLLM)',
    'components/model_editors/ConnectorConfigEditor.vue': UNTRANSLATED + ' (the Todo entity label)',
    'components/model_editors/UserFileEditor.vue': NOT_LANGUAGE + ' (MB)',
    'components/settings/ApiSettings.vue': UNTRANSLATED + ' (the sentence about saving the token)',
    'components/settings/StartPageSettings.vue': UNTRANSLATED + ' (the Drag to reorder label)',
    'pages/404Page.vue': UNTRANSLATED + ' (the nothing-here message)',
    'pages/PropertyEditorPage.vue': NOT_LANGUAGE + ' (FDC, the FoodData Central source)',
    'pages/RecipeImportPage.vue': NOT_LANGUAGE + ' (the file type names JSON/HTML)',
    'pages/SettingsPage.vue': UNTRANSLATED + ' (the Space and Admin section headings)',
}

describe('the detector', () => {
    it('finds text between tags and a plain label', () => {
        const text = '<template><v-card><v-card-title>Recipes</v-card-title><v-text-field label="Name" /></v-card></template>'
        expect(textNodes(text)).toEqual(['Recipes'])
        expect(textAttributes(text)).toEqual(['label="Name"'])
    })

    it('leaves translated, bound and interpolated text alone', () => {
        const text = '<template><div><v-card-title>{{ $t(\'Recipes\') }}</v-card-title><v-text-field :label="$t(\'Name\')" v-bind:title="x" @click="a => b" /></div></template>'
        expect(textNodes(text)).toEqual([])
        expect(textAttributes(text)).toEqual([])
    })

    it('leaves icon names, comments, entities and text outside the template alone', () => {
        const text = '<template><div><!-- Some comment --><v-icon>fa-solid fa-minus</v-icon><v-icon>$help</v-icon>&nbsp;</div></template><script>const label="Hello"</script>'
        expect(textNodes(text)).toEqual([])
        expect(textAttributes(text)).toEqual([])
    })

    it('is not confused by an arrow function or a greater-than sign inside an attribute', () => {
        const text = '<template><v-btn @click="items.filter(i => i.id > 3)" :disabled="n > 2">{{ n }}</v-btn></template>'
        expect(textNodes(text)).toEqual([])
    })
})

describe('hard-coded text in templates', () => {
    it('is only in the files listed in EXCEPTIONS', () => {
        const unlisted = Object.entries(sources).map(([key, text]) => [relative(key), hardCoded(text)] as const).filter(([file, n]) => n > 0 && !(file in EXCEPTIONS)).map(([file, n]) => `${file}: ${n}`)
        expect(unlisted, 'write the text as a translation key ($t(...), en.json), or list the file in EXCEPTIONS with the reason').toEqual([])
    })

    it('has no listed file that is now clean or missing', () => {
        const stale = Object.keys(EXCEPTIONS).filter(file => !(`../${file}` in sources) || hardCoded(sources[`../${file}`]!) === 0)
        expect(stale, 'remove it from EXCEPTIONS').toEqual([])
    })

    it('has a reason for every listed file', () => {
        expect(Object.entries(EXCEPTIONS).filter(([, reason]) => reason.trim().length < 10).map(([file]) => file)).toEqual([])
    })
})
