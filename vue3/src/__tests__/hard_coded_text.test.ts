/**
 * Text a person reads is written as a translation key ($t('Name')), never as English: in a template, text between tags, the
 * attributes in TEXT_NAMES written plain or bound to a literal, and literals inside {{ }}; in a template or in a script, the literal
 * message of addMessage(), the `title` of a choice, menu entry, table header or message object, and a `label` that is no en.json key.
 *
 * What there is today is listed in EXCEPTIONS per file, as the exact texts, with why. A new one fails, a second one in a listed file
 * fails, a changed one fails, and a listed one that is gone fails, so what is listed can only shrink. Text that is not language (an icon
 * name, a product, theme or file-type name, a unit) is listed too, with that reason.
 *
 * Heuristics, not a proof. Not seen: English that reaches the screen through a variable, a function's result or a constant
 * (const m = 'Name'; addMessage(type, m)); addMessage under another name; a dialog or helper that takes a string of its own; a plain
 * object {name: 'Name'} used as a choice; a {label: 'Delete'} that is a key's name and is shown untranslated; a component's prop default; an attribute not in TEXT_NAMES; text built in
 * a render function; and a `title` in types/Models.ts that has a `key`, which is read as a translation key there.
 */
import ts from 'typescript'
import {parse} from 'vue/compiler-sfc'
import {describe, expect, it} from 'vitest'
import en from '@/locales/en.json'

const sources = import.meta.glob(['../**/*.{vue,ts}', '!../__tests__/**', '!../openapi/**'], {query: '?raw', import: 'default', eager: true}) as Record<string, string>
const relative = (key: string) => key.replace(/^\.\.\//, '')

const TAG = /<\/?[A-Za-z](?:"[^"]*"|'[^']*'|[^>"'])*>/g
const TEXT_NAMES = 'label|title|placeholder|aria-label|hint|text|subtitle|description|alt|tooltip|clear-label|no-data-text|loading-text|empty-text|no-results-text|clearLabel|noDataText|loadingText|emptyText|noResultsText'
const TEXT_ATTRIBUTE = new RegExp(`(?<![\\w:.@#-])(?:${TEXT_NAMES})=(?:"[^"]*[A-Za-z]{2,}[^"]*"|'[^']*[A-Za-z]{2,}[^']*')`, 'g')
const BOUND_TEXT_NAME = new RegExp(`^(?::|v-bind:)(?:${TEXT_NAMES})$`)
const ICON_NAME = /^(?:\$\w+|fa-[\w-]+(?:\s+fa-[\w-]+)*\s*)$/
const LETTERS = /[A-Za-z]{2,}/
/** one attribute of a tag, with its value */
const ATTRIBUTE = /\s([^\s"'<>/=]+)=(?:"([^"]*)"|'([^']*)')/g
/** here a `title` beside a `key` is the translation key of a column header */
const KEY_TITLES = 'types/Models.ts'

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
        .filter(node => LETTERS.test(node) && !ICON_NAME.test(node))

/** the text attributes written as plain text rather than bound to a translation */
export const textAttributes = (text: string): string[] =>
    [...templateOf(text).matchAll(TAG)].flatMap(tag => [...tag[0].matchAll(TEXT_ATTRIBUTE)].map(attribute => attribute[0]))

const isWords = (text: string) => LETTERS.test(text) && !ICON_NAME.test(text)

/**
 * the literals an expression can put on the screen: a call such as $t('Name') puts none, whatever its arguments are. An object is read
 * as a message, by its title and text
 */
function shown(node: ts.Expression): string[] {
    if (ts.isObjectLiteralExpression(node)) {
        return node.properties.flatMap(property => ts.isPropertyAssignment(property) && ['title', 'text'].includes(nameOf(property.name)) ? shown(property.initializer) : [])
    }
    if (ts.isStringLiteralLike(node)) return isWords(node.text) ? [node.text] : []
    if (ts.isTemplateExpression(node)) {
        const written = [node.head.text, ...node.templateSpans.map(span => span.literal.text)].join('${}')
        return [...(isWords(written) ? [written] : []), ...node.templateSpans.flatMap(span => shown(span.expression))]
    }
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node)) return shown(node.expression)
    if (ts.isConditionalExpression(node)) return [...shown(node.whenTrue), ...shown(node.whenFalse)]
    if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind
        if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return shown(node.right)
        const either = [ts.SyntaxKind.PlusToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]
        return either.includes(operator) ? [...shown(node.left), ...shown(node.right)] : []
    }
    return []
}

const parseCode = (code: string) => ts.createSourceFile('code.ts', code, ts.ScriptTarget.Latest, true)
const nameOf = (node: ts.Node | undefined): string => node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) ? node.text : ''

/** the English a piece of code hands to the screen: messages, and the titles of choices, menu entries, headers and message objects */
export function codeText(code: string, keysAreTitles = false): string[] {
    const found: string[] = []
    const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node)) {
            const called = ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression
            const message = node.arguments[1]
            if (nameOf(called) === 'addMessage' && message) found.push(...shown(message).map(text => `addMessage: ${text}`))
        }
        if (ts.isObjectLiteralExpression(node)) {
            const names = node.properties.map(property => nameOf(property.name))
            const title = node.properties.find(property => nameOf(property.name) === 'title')
            const beside = ['value', 'to', 'href', 'onClick', 'text',...(keysAreTitles ? [] : ['key'])]
            if (title && ts.isPropertyAssignment(title) && names.some(name => beside.includes(name))) {
                found.push(...shown(title.initializer).map(text => `title: ${text}`))
            }
            // a `label` is most often a translation key, translated where it is shown: one that en.json does not have is not
            const label = node.properties.find(property => nameOf(property.name) === 'label')
            if (label && ts.isPropertyAssignment(label)) {
                found.push(...shown(label.initializer).filter(text => !(text in en)).map(text => `label: ${text}`))
            }
        }
        ts.forEachChild(node, visit)
    }
    visit(parseCode(code))
    return found
}

/** the literals of one template expression */
function expressionText(expression: string): string[] {
    const statement = parseCode(`(${expression})`).statements[0]
    return statement && ts.isExpressionStatement(statement) ? shown(statement.expression) : []
}

/** English written as code inside a template: bound text attributes, {{ }}, and what codeText() finds in any of them */
export function boundText(text: string): string[] {
    const template = templateOf(text)
    const attributes = [...template.matchAll(TAG)].flatMap(tag => [...tag[0].matchAll(ATTRIBUTE)]).flatMap(match => {
        const name = match[1]!
        const value = match[2] ?? match[3]!
        if (!/^(?::|@|v-)/.test(name)) return []
        const literals = BOUND_TEXT_NAME.test(name) ? expressionText(value).map(literal => `${name}: ${literal}`) : []
        return [...literals, ...codeText(name.startsWith('@') ? value : `(${value})`)]
    })
    const interpolations = [...template.matchAll(/\{\{([\s\S]*?)\}\}/g)].flatMap(match => {
        const expression = match[1]!
        return [...expressionText(expression).map(literal => `{{ ${literal} }}`), ...codeText(`(${expression})`)]
    })
    return [...attributes, ...interpolations]
}

/** everything found in one file, sorted */
export function hardCoded(path: string, text: string): string[] {
    const keysAreTitles = path === KEY_TITLES
    if (!path.endsWith('.vue')) return codeText(text, keysAreTitles).sort()
    const {descriptor} = parse(text)
    const scripts = [descriptor.script, descriptor.scriptSetup].flatMap(block => block ? codeText(block.content, keysAreTitles) : [])
    return [...textNodes(text), ...textAttributes(text), ...boundText(text), ...scripts].sort()
}

type Listed = {found: string[], reason: string}

/** each of `from` that `other` has fewer of */
function without(from: string[], other: string[]): string[] {
    const left = [...other]
    return from.filter(item => {
        const at = left.indexOf(item)
        if (at < 0) return true
        left.splice(at, 1)
        return false
    })
}

/** what is wrong between the hard-coded texts per file and the listed exceptions, as readable lines */
export const exceptionProblems = (found: Record<string, string[]>, exceptions: Record<string, Listed>): string[] => [
    ...Object.entries(found).filter(([file, texts]) => texts.length > 0 && !(file in exceptions)).map(([file, texts]) => `${file}: not listed: ${JSON.stringify(texts)}`),
    ...Object.entries(exceptions).flatMap(([file, listed]) => {
        const texts = found[file] ?? []
        if (texts.length === 0) return [`${file}: nothing found any more, remove it from EXCEPTIONS`]
        const added = without(texts, listed.found)
        const gone = without(listed.found, texts)
        return [
            ...(added.length ? [`${file}: new English text, write it as a key: ${JSON.stringify(added)}`] : []),
            ...(gone.length ? [`${file}: listed but gone, remove it from the list: ${JSON.stringify(gone)}`] : []),
        ]
    }),
    ...Object.entries(exceptions).filter(([, listed]) => listed.reason.trim().length < 10).map(([file]) => `${file}: needs a reason`),
]

const UNTRANSLATED = 'English that was never made a translation key; move it into en.json'
const NOT_LANGUAGE = 'a name, abbreviation, unit or code sample that is the same in every language, not text to translate'

const THEME = 'the names of the colour themes, which are proper names'

const EXCEPTIONS: Record<string, Listed> = {
    'apps/tandoor/Tandoor.vue': {reason: NOT_LANGUAGE + ' (the product name)', found: ['Tandoor']},
    'components/dialogs/ApiTokenHelpDialog.vue': {reason: NOT_LANGUAGE + ' (an Authorization header and a curl command)', found: [
        'Authorization: Bearer TOKEN', "curl -X GET http://your.domain.com/api/recipe/ -H 'Authorization: Bearer TOKEN'"]},
    'components/dialogs/AutoPlanDialog.vue': {reason: UNTRANSLATED + ' (AND and OR, which name the two ways of matching: the wording is not settled)', found: ['AND', 'OR']},
    'components/dialogs/ImportTandoorDialog.vue': {reason: NOT_LANGUAGE + ' (the address tandoor.dev)', found: ['tandoor.dev']},
    'components/display/HelpView.vue': {reason: NOT_LANGUAGE + ' (GitHub and Weblate, the names on the links to them)', found: ['GitHub', 'Weblate']},
    'components/display/ShoppingListView.vue': {reason: UNTRANSLATED + ': the panels of developer counters shown to a server in debug mode, named after the variables they print', found: [
        'Auto Sync Debug', 'Has Failed Items:', 'Length:', 'Run Sync', 'Sync Queue Debug', 'Undo Debug', 'autoSyncLastTimestamp:', 'autoSyncTimeoutId:', 'currentlyUpdating:', 'hasFocus:']},
    'components/display/SpaceLimitsInfo.vue': {reason: NOT_LANGUAGE + ' (MB)', found: ['/ MB']},
    'components/display/ThankYouNote.vue': {reason: NOT_LANGUAGE + ' (GitHub Sponsors)', found: ['GitHub Sponsors']},
    'components/inputs/GlobalSearchDialog.vue': {reason: NOT_LANGUAGE + ' (esc, the name printed on the key)', found: ['esc']},
    'components/inputs/UserFileField.vue': {reason: NOT_LANGUAGE + ' (MB)', found: ['{{  MB }}']},
    'components/model_editors/AiProviderEditor.vue': {reason: NOT_LANGUAGE + ' (LiteLLM)', found: ['LiteLLM']},
    'components/model_editors/SpaceEditor.vue': {reason: NOT_LANGUAGE + ' (image sizes and the file types SVG and CSS, after a translated word)', found: [
        ':label:  128x128px', ':label:  144x144px', ':label:  180x180px', ':label:  192x192px', ':label:  32x32px', ':label:  512x512px', ':label:  CSS', ':label:  SVG']},
    'components/model_editors/UserFileEditor.vue': {reason: NOT_LANGUAGE + ' (MB)', found: ['MB']},
    'components/settings/CosmeticSettings.vue': {reason: THEME, found: [
        'title: Cerulean', 'title: Flat', 'title: Midnight', 'title: Slate', 'title: Tandoor', 'title: Tandoor Dark']},
    'pages/PropertyEditorPage.vue': {reason: NOT_LANGUAGE + ' (FDC, the FoodData Central source)', found: ['FDC', 'FDC']},
    'pages/RecipeImportPage.vue': {reason: NOT_LANGUAGE + ' (the file type names JSON/HTML, and an example of an address)', found: [
        ':label:  (https://...)', 'label="JSON/HTML"', 'title="JSON/HTML"']},
    'pages/WelcomePage.vue': {reason: THEME, found: ['title: Tandoor', 'title: Tandoor Dark']},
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

    it('finds the text a component shows when it is empty, loading or cleared', () => {
        const text = '<template><x clear-label="All" no-data-text="Nothing here" loading-text="Wait" empty-text="Empty" no-results-text="None" /></template>'
        expect(textAttributes(text)).toEqual(['clear-label="All"', 'no-data-text="Nothing here"', 'loading-text="Wait"', 'empty-text="Empty"', 'no-results-text="None"'])
    })

    it('finds text split over lines, after a self-closing tag and in a slot template', () => {
        const text = '<template><v-btn>\n    Save\n    now\n</v-btn><v-spacer />Left over<template #title>A title</template></template>'
        expect(textNodes(text)).toEqual(['Save now', 'Left over', 'A title'])
    })

    it('leaves translated, bound and interpolated text alone', () => {
        const text = '<template><div><v-card-title>{{ $t(\'Recipes\') }}</v-card-title><v-text-field :label="$t(\'Name\')" v-bind:title="x" @click="a => b" /></div></template>'
        expect(textNodes(text)).toEqual([])
        expect(textAttributes(text)).toEqual([])
        expect(boundText(text)).toEqual([])
    })

    it('leaves icon names, comments, entities and text outside the template alone', () => {
        const text = '<template><div><!-- Some comment --><v-icon>fa-solid fa-minus</v-icon><v-icon>$help</v-icon>&nbsp;</div></template><script>const label="Hello"</script>'
        expect(textNodes(text)).toEqual([])
        expect(textAttributes(text)).toEqual([])
    })

    it('finds a literal bound to a text attribute, however it is picked', () => {
        const text = '<template><x :label="\'Name\'" v-bind:title="a ? \'Open\' : $t(\'Closed\')" :hint="b || `Up to ${n} files`" :subtitle="c && \'Done\'" :text="d ?? \'by \' + e" /></template>'
        expect(boundText(text)).toEqual([':label: Name', 'v-bind:title: Open', ':hint: Up to ${} files', ':subtitle: Done', ':text: by '])
    })

    it('leaves a bound key, a comparison, an icon and an unrelated binding alone', () => {
        const text = '<template><x :label="$t(\'Name\')" :title="t(a ? \'Yes\' : \'No\')" :hint="x === \'abc\' ? y : z" :text="`${a} (${b})`" :color="\'primary\'" :class="{\'is-open\': o}" /><v-icon>{{ o ? \'fa-solid fa-minus\' : \'$help\' }}</v-icon></template>'
        expect(boundText(text)).toEqual([])
    })

    it('finds a literal inside {{ }}', () => {
        expect(boundText('<template><div>{{ n }} {{ done ? \'Finished\' : \'\' }} {{ m + \' min\' }}</div></template>')).toEqual(['{{ Finished }}', '{{  min }}'])
    })

    it('finds a choice and a message written in the template', () => {
        const text = '<template><v-select :items="[{title: \'Small\', value: 1}]" /><v-btn @click="open = false; useMessageStore().addMessage(type, \'Closed it\')" /></template>'
        expect(boundText(text)).toEqual(['title: Small', 'addMessage: Closed it'])
    })

    it('finds the message of addMessage, as text, as a choice of texts or as an object', () => {
        expect(codeText('useMessageStore().addMessage(MessageType.ERROR, "no steps")')).toEqual(['addMessage: no steps'])
        expect(codeText('addMessage(a, failed ? `Lost ${n}` : t(\'Saved\'), 5000)')).toEqual(['addMessage: Lost ${}'])
        expect(codeText('store.addMessage(a, {title: \'Oh no\', text: \'It broke\'})')).toEqual(['addMessage: Oh no', 'addMessage: It broke', 'title: Oh no'])
        expect(codeText('addMessage(a, t(\'Saved\'))\naddMessage(a, {title: t(\'X\'), text: \'\'})\n// addMessage(a, "in a comment")')).toEqual([])
    })

    it('finds the title of a choice, a menu entry, a column header and a message object', () => {
        const code = 'const a = [{title: \'Simple\', value: \'plain\'}, {title: \'Home\', to: {name: \'Start\'}}, {title: \'Actions\', key: \'action\'}, {title: \'Oops\', text: x}]'
        expect(codeText(code)).toEqual(['title: Simple', 'title: Home', 'title: Actions', 'title: Oops'])
    })

    it('finds the title of a menu entry that is a link or runs an action', () => {
        const code = 'const a = [{title: \'Logout\', href: url}, {title: \'Print it\', onClick: () => print()}]'
        expect(codeText(code)).toEqual(['title: Logout', 'title: Print it'])
    })

    it('finds a label that is not a translation key', () => {
        expect(codeText('const a = [{label: \'Wide banner\', ratio: 3}, {label: \'Delete\'}, {label: \'≥ 1\'}, {label: \'\'}]')).toEqual(['label: Wide banner'])
    })

    it('reads a title beside a key as a translation key only where it is one', () => {
        expect(codeText('const h = {title: \'Name\', key: \'name\'}', true)).toEqual([])
        expect(hardCoded('types/Models.ts', 'const h = [{title: \'Name\', key: \'name\'}, {title: \'Big\', value: 1}]')).toEqual(['title: Big'])
        expect(hardCoded('types/Other.ts', 'const h = {title: \'Name\', key: \'name\'}')).toEqual(['title: Name'])
    })

    it('leaves a translated title, a number and a route title alone', () => {
        expect(codeText('const a = [{title: t(\'Home\'), to: x}, {title: \'10\', value: 10}, {path: \'/\', meta: {title: \'Welcome\'}}]')).toEqual([])
    })

    it('reads every script block of a component', () => {
        const text = '<script lang="ts">addMessage(a, "First one")</script>\n<script setup lang="ts">const o = {title: \'Second\', value: 2}</script>\n<template><div></div></template>'
        expect(hardCoded('a.vue', text)).toEqual(['addMessage: First one', 'title: Second'])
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
        expect(boundText(text)).toEqual([])
    })
})

describe('exceptionProblems', () => {
    const listed = {'a.vue': {found: ['Save', 'Save'], reason: 'English never made a key'}}

    it('has nothing to say when the texts are the listed ones', () => {
        expect(exceptionProblems({'a.vue': ['Save', 'Save'], 'b.vue': []}, listed)).toEqual([])
    })

    it('reports a file that is not listed', () => {
        expect(exceptionProblems({'a.vue': ['Save', 'Save'], 'b.vue': ['Save']}, listed)).toEqual(['b.vue: not listed: ["Save"]'])
    })

    it('reports a further one of a listed text, and another text in a listed file', () => {
        expect(exceptionProblems({'a.vue': ['Save', 'Save', 'Save']}, listed)).toEqual(['a.vue: new English text, write it as a key: ["Save"]'])
        expect(exceptionProblems({'a.vue': ['Save', 'Close']}, listed)).toEqual([
            'a.vue: new English text, write it as a key: ["Close"]',
            'a.vue: listed but gone, remove it from the list: ["Save"]',
        ])
    })

    it('reports fewer than listed, and none at all, so the list can only shrink', () => {
        expect(exceptionProblems({'a.vue': ['Save']}, listed)).toEqual(['a.vue: listed but gone, remove it from the list: ["Save"]'])
        expect(exceptionProblems({}, listed)).toEqual(['a.vue: nothing found any more, remove it from EXCEPTIONS'])
    })

    it('reports a listed file without a real reason', () => {
        expect(exceptionProblems({'a.vue': ['Save']}, {'a.vue': {found: ['Save'], reason: 'todo'}})).toEqual(['a.vue: needs a reason'])
    })
})

describe('hard-coded text', () => {
    it('is only what EXCEPTIONS lists, and no more of it', () => {
        const found = Object.fromEntries(Object.entries(sources).map(([key, text]) => [relative(key), hardCoded(relative(key), text)]))
        expect(exceptionProblems(found, EXCEPTIONS), 'write new text as a translation key ($t(...), en.json); list a file in EXCEPTIONS only with a reason').toEqual([])
    })
})
