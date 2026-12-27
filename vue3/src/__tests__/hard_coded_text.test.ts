/**
 * Text a person reads is written as a translation key ($t('Name')), never as English in a template: text between tags, and the
 * label, title, placeholder, aria-label, hint, text, subtitle, description, alt and tooltip attributes written without a binding.
 *
 * A file that has some today is listed in EXCEPTIONS with how many and why. It fails when it has more (new English text), and when it has
 * fewer until the count is lowered, so what is listed can only shrink. Text that is not language (an icon name between <v-icon> tags, a
 * product or file-type name, a unit) is listed too, with that reason.
 * The check reads the template as text, not as a parse tree: it is a heuristic, like conventions.test.ts. It covers .vue templates only,
 * and not a string bound in an attribute (:label="'Name'"), which is rare.
 */
import {describe, expect, it} from 'vitest'

const sources = import.meta.glob(['../**/*.vue', '!../__tests__/**'], {query: '?raw', import: 'default', eager: true}) as Record<string, string>
const relative = (key: string) => key.replace(/^\.\.\//, '')

const TAG = /<\/?[A-Za-z](?:"[^"]*"|'[^']*'|[^>"'])*>/g
const TEXT_ATTRIBUTE = /(?<![\w:.@#-])(?:label|title|placeholder|aria-label|hint|text|subtitle|description|alt|tooltip)=(?:"[^"]*[A-Za-z]{2,}[^"]*"|'[^']*[A-Za-z]{2,}[^']*')/g
const ICON_NAME = /^(?:\$\w+|fa-[\w-]+(?:\s+fa-[\w-]+)*\s*)$/

const templateOf = (text: string): string => {
    const start = text.indexOf('<template>')
    const end = text.lastIndexOf('</template>')
    return start >= 0 && end > start ? withoutComments(text.slice(start, end)) : ''
}

/** repeated until nothing changes, so a comment opening inside another cannot leave a piece of one behind */
const withoutComments = (text: string): string => {
    let previous: string
    do {
        previous = text
        text = text.replace(/<!--[\s\S]*?-->/g, '')
    } while (text !== previous)
    return text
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

type Listed = {count: number, reason: string}

/** what is wrong between the number of hard-coded texts per file and the listed exceptions, as readable lines */
export const exceptionProblems = (counts: Record<string, number>, exceptions: Record<string, Listed>): string[] => [
    ...Object.entries(counts).filter(([file, n]) => n > 0 && !(file in exceptions)).map(([file, n]) => `${file}: ${n} found, not listed`),
    ...Object.entries(exceptions).flatMap(([file, listed]) => {
        const n = counts[file] ?? 0
        if (n > listed.count) return [`${file}: ${n} found, ${listed.count} listed: new English text, write it as a key`]
        if (n === 0) return [`${file}: nothing found any more, remove it from EXCEPTIONS`]
        if (n < listed.count) return [`${file}: ${n} found, ${listed.count} listed: lower the count`]
        return []
    }),
    ...Object.entries(exceptions).filter(([, listed]) => listed.reason.trim().length < 10).map(([file]) => `${file}: needs a reason`),
]

const UNTRANSLATED = 'English that was never made a translation key; move it into en.json'
const NOT_LANGUAGE = 'a name, abbreviation, unit or code sample that is the same in every language, not text to translate'

const EXCEPTIONS: Record<string, Listed> = {
    'apps/tandoor/Tandoor.vue': {count: 1, reason: NOT_LANGUAGE + ' (the product name)'},
    'components/dialogs/ApiTokenHelpDialog.vue': {count: 2, reason: NOT_LANGUAGE + ' (an Authorization header and a curl command)'},
    'components/dialogs/AutoPlanDialog.vue': {count: 2, reason: UNTRANSLATED + ' (AND and OR)'},
    'components/dialogs/ImportTandoorDialog.vue': {count: 1, reason: NOT_LANGUAGE + ' (the address tandoor.dev)'},
    'components/dialogs/MessageListDialog.vue': {count: 2, reason: UNTRANSLATED + ' (a Filter label and a Search label)'},
    'components/display/HelpView.vue': {count: 76, reason: UNTRANSLATED + ': the paragraphs and headings of the help page, to be translated as a batch'},
    'components/display/RecipeView.vue': {count: 2, reason: UNTRANSLATED + ' (the unit min)'},
    'components/display/ShoppingListView.vue': {count: 12, reason: UNTRANSLATED + ' (the New Input switch, and the debug panel and its Show Debug Info switch, which only show when the server runs in debug mode)'},
    'components/display/SpaceLimitsInfo.vue': {count: 1, reason: NOT_LANGUAGE + ' (MB)'},
    'components/display/ThankYouNote.vue': {count: 1, reason: NOT_LANGUAGE + ' (GitHub Sponsors)'},
    'components/inputs/GlobalSearchDialog.vue': {count: 2, reason: UNTRANSLATED + ' (the Search placeholder and the esc key hint)'},
    'components/model_editors/AccessTokenEditor.vue': {count: 1, reason: UNTRANSLATED + ' (the Token label)'},
    'components/model_editors/AiProviderEditor.vue': {count: 1, reason: NOT_LANGUAGE + ' (LiteLLM)'},
    'components/model_editors/ConnectorConfigEditor.vue': {count: 1, reason: UNTRANSLATED + ' (the Todo entity label)'},
    'components/model_editors/UserFileEditor.vue': {count: 1, reason: NOT_LANGUAGE + ' (MB)'},
    'components/settings/ApiSettings.vue': {count: 1, reason: UNTRANSLATED + ' (the sentence about saving the token)'},
    'components/settings/StartPageSettings.vue': {count: 1, reason: UNTRANSLATED + ' (the Drag to reorder label)'},
    'pages/404Page.vue': {count: 1, reason: UNTRANSLATED + ' (the nothing-here message)'},
    'pages/PropertyEditorPage.vue': {count: 2, reason: NOT_LANGUAGE + ' (FDC, the FoodData Central source)'},
    'pages/RecipeImportPage.vue': {count: 2, reason: NOT_LANGUAGE + ' (the file type names JSON/HTML)'},
    'pages/SettingsPage.vue': {count: 2, reason: UNTRANSLATED + ' (the Space and Admin section headings)'},
}

describe('the detector', () => {
    it('finds text between tags and a plain label', () => {
        const text = '<template><v-card><v-card-title>Recipes</v-card-title><v-text-field label="Name" /></v-card></template>'
        expect(textNodes(text)).toEqual(['Recipes'])
        expect(textAttributes(text)).toEqual(['label="Name"'])
    })

    it('finds a single-quoted attribute and a tooltip', () => {
        const text = '<template><v-btn label=\'Save it\' tooltip="Saves the recipe" /></template>'
        expect(textAttributes(text)).toEqual(['label=\'Save it\'', 'tooltip="Saves the recipe"'])
    })

    it('finds text split over lines, after a self-closing tag and in a slot template', () => {
        const text = '<template><v-btn>\n    Save\n    now\n</v-btn><v-spacer />Left over<template #title>A title</template></template>'
        expect(textNodes(text)).toEqual(['Save now', 'Left over', 'A title'])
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

    it('reads a very long unterminated tag in linear time', () => {
        const started = Date.now()
        textNodes('<template><a' + 'b'.repeat(20000) + '"</template>')
        expect(Date.now() - started).toBeLessThan(500)
    })

    it('reads a long run of icon-like words in linear time', () => {
        const started = Date.now()
        textNodes('<template><div>' + 'fa-'.repeat(34) + '!</div></template>')
        expect(Date.now() - started).toBeLessThan(500)
    })

    it('removes a comment that has another comment opening inside it', () => {
        expect(textNodes('<template><div><!-<!-- inner -->- left --></div></template>')).toEqual([])
    })

    it('is not confused by an arrow function or a greater-than sign inside an attribute', () => {
        const text = '<template><v-btn @click="items.filter(i => i.id > 3)" :disabled="n > 2">{{ n }}</v-btn></template>'
        expect(textNodes(text)).toEqual([])
    })
})

describe('exceptionProblems', () => {
    const listed = {'a.vue': {count: 2, reason: 'English never made a key'}}

    it('has nothing to say when the counts are the listed ones', () => {
        expect(exceptionProblems({'a.vue': 2, 'b.vue': 0}, listed)).toEqual([])
    })

    it('reports a file that is not listed', () => {
        expect(exceptionProblems({'a.vue': 2, 'b.vue': 1}, listed)).toEqual(['b.vue: 1 found, not listed'])
    })

    it('reports new English in a listed file', () => {
        expect(exceptionProblems({'a.vue': 3}, listed)).toEqual(['a.vue: 3 found, 2 listed: new English text, write it as a key'])
    })

    it('reports fewer than listed, and none at all, so the list can only shrink', () => {
        expect(exceptionProblems({'a.vue': 1}, listed)).toEqual(['a.vue: 1 found, 2 listed: lower the count'])
        expect(exceptionProblems({}, listed)).toEqual(['a.vue: nothing found any more, remove it from EXCEPTIONS'])
    })

    it('reports a listed file without a real reason', () => {
        expect(exceptionProblems({'a.vue': 1}, {'a.vue': {count: 1, reason: 'todo'}})).toEqual(['a.vue: needs a reason'])
    })
})

describe('hard-coded text in templates', () => {
    it('is only what EXCEPTIONS lists, and no more of it', () => {
        const counts = Object.fromEntries(Object.entries(sources).map(([key, text]) => [relative(key), hardCoded(text)]))
        expect(exceptionProblems(counts, EXCEPTIONS), 'write new text as a translation key ($t(...), en.json); list a file in EXCEPTIONS only with a reason').toEqual([])
    })
})
