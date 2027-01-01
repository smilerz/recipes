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
    'components/display/HelpView.vue': {reason: UNTRANSLATED + ': the help page, whose sentences hold links and typing mistakes, so how to cut it into keys is a piece of work of its own (audit c1397)', found: [
        ". Languages with at least % frontend translation are available in the language picker.",
        "A Recipe consists of multiple Steps.",
        "A parent groups related items. For example, \"Citrus\" can be the parent of \"Lemon\" and \"Lime\". When you search for a parent food, Tandoor also finds recipes that use any of its children.",
        "Adding Properties manually to every food can be cumbersome. To make it easier you can import the Community curated Open Data Database. If that is not enough you can open the Property Editor through the context menu on your recipe.",
        "Additionally a Recipe can have Properties, Comments, Keywords and more.",
        "Additionally you can use custom unit conversion to convert between volume and weight through the specific density of a food (e.g. 1 cup of flour = 120 g). These conversions are used to calculate the Properties for a Recipe and might allow cosmetic display changes later.",
        "After creating a new Book on the books page you can either add recipes manually or you can add a Saved Search Filter to automatically load recipes into your book based on pre defined search criteria.",
        "All your data is stored in a Space where you can invite other people to collaborate on your recipe database. Typcially the members of a space belong to one family/household/organization.",
        "Backend",
        "Besides manually creating them you can also import them from various different places.",
        "Books are a a way to structure and explore your recipe collection. They are similar to keywords but show you a bit more details when looking through them.",
        "Both Foods and Keywords can be organized into hierarchies — parent-child trees that affect how Tandoor searches and substitutes items.",
        "Clicking on the warning triangle allows you to see the individual property amounts of each food and where Properties or Unit Conversions are missing.",
        "Contribute",
        "Delete all: Delete all entries associated with this line.",
        "Depending on your subscription you will have different AI Credits available for your space every month. Additionally you might have a Credit balance that will be used once your monthly limit is reached.",
        "Did you know?",
        "Each Step has Ingreditens (which are at least a Food but typically consist of amount, Unit and Food). A Step can also contain instuctions, times, files or link to another Recipe.",
        "Each line in the shopping list can contain multiple entries of the same Food. By clicking on a line you can open a dialog that allows you to see the details and perform various actions.",
        "Edit: Open the Food's Editor",
        "Editor",
        "Food Properties are entered based on a certain amount of food (often 100 g). Unit Conversions allow Tandoor to calculate the property amount if a Food is given in a different unit (e.g. 1kg or 1 cup).",
        "Foods are also used or created when adding entries to the shopping list.",
        "Foods have multiple uses in Tandoor. Their most important task is to be part of recipe ingredients together with an amount and a unit.",
        "Frontend",
        "GitHub",
        "Here you can view all Foods in a Recipe and their respective properties. You can also quickly assign FDC ID's to both Foods and Property Types and import the data from the FDC Database.",
        "If you already have an existing Recipe database in another format there is also a good chance Tandoor will have an importer for that program.",
        "If you need a bit more fine tuning for your search you can open the advances search and search for all kinds of different things like keywords, foods or ratings.",
        "Ignore: Check this Food of the list and do not add it again when adding a recipe to the shopping list",
        "Keywords are a very flexible Tool to help you organize your recipe collection. Keywords can quickly be created when editing a Recipe by just typing into the Keywords field or they can be created through the Keyword Editor.",
        "Meal Types allow you to categorize the different Meal Plan Entries.",
        "Merging combines two items into one. All recipes using the source item are updated to use the target instead. The source item is permanently deleted. This is useful for cleaning up duplicates.",
        "Moves an item to the top level of the hierarchy, removing its parent relationship.",
        "Once you have performed an advanced search you can save the search filter to easily retrieve it later.",
        "Postpone: Hide the entry from the shopping list for a certain time (specified in the settings)",
        "Properties are shown below every recipe as soon as you setup your first Property Types. A small warning triangle is shown if there are missing values for one of the Foods in the recipe.",
        "Recipes are the foundation of your Tandoor space. A Recipe has one or more steps that contain ingredients, instructions and other information. Ingredients in turn consist of an amount, a unit and a food, allowing recipes to be scaled, nutrition's to be calculated and shopping to be organized.",
        "Recipes, by default, are visible to all members of your space. Setting them to private means only you can see it. After setting it to private you can manually specify the people who should be able to view the recipe. You can also create a share link for the recipe to share it with everyone that has access to the link.",
        "Setting a base unit allows you to name your Unit however you want (e.g. grams, g, G, gram) while allowing Tandoor to automatically convert between the units in the same system (weight/volume, e.g. from g to kg or from cup to pint).",
        "Some AI Providers are available globally for every space to use. You can also configure additional AI Providers for your space only.",
        "Sponsor",
        "Tandoor has several functions that allow you to use AI to automatically perform certain tasks like importing recipes from a PDFs or images.",
        "Tandoor is Open Source and available to anyone for free to host on their own server. Thousands of hours have been spend making Tandoor what it is today. You can help make Tandoor even better by contributing or helping financing the effort.",
        "Tandoor is one of the most most powerful recipe management suits available. It has constantly been improved since its first version in 2018. This knowledgebase explains all important features and concepts. Explore it to find out how Tandoor can help you improve your daily cooking routine or search for specific features to help you understand them.",
        "Tandoor is translated by volunteers using",
        "The Properties system allows you to add additional data to your Foods and Recipes in the respective editors. Most commonly you would use this to add nutrition facts but the system can also be used to track prices, dietary points or any other kind of property.",
        "The Recipe importer is one of the most powerful features of Tandoor and allows you to quickly add recipes in multiple different ways.",
        "The Shopping list automatically syncronizes when multiple people have it open so you can shop with multiple devices.",
        "The easiest is to import from a URL. If that is not enough you can also import from an Image or PDF file using AI.",
        "The global quick search can be opened from any page in Tandoor by pressing the search icon in the top right corner. Here you can quickly search through your recipes and open them.",
        "There are two ways to search for Recipes.",
        "This is done by hitting the save button in the advanced search form. To load a search filter you simply select it from the selection box and hit the load button.",
        "Through the menu you can also configure which information you want to be displayed or how the list should be sorted.",
        "Tip: Using Emojis in Keywords makes them easy to recognize.",
        "To plan what you want to eat you can create a Meal Plan. Each Meal Plan consists of at least a title or a recipe, a date and a Meal Type. Meal Plan entries a private by default and can either be shared individually or using a preset in the meal plan settings.",
        "To prevent accidental AI cost you can review your AI usage using the AI Log. The Server Administrator can also set AI usage limits for your space (either monthly or using a balance).",
        "To use AI you must first configure an AI Provider. This can also be done globally for all spaces by the person operating your Tandoor Server.",
        "Typical keywords include meal types (breakfast, lunch, dinner, ...), couise (american, italian, ...) or diet (vegan, vegetarian, ..).",
        "Units allow you to measure how much of something you need in a recipe or on a shopping list. They are also essential for the calculation of Properties.",
        "Using the Food editor you can also add properties to a food or link the food to another recipe or external URL.",
        "View",
        "Weblate",
        "Website",
        "Welcome to Tandoor 2",
        "When adding a Property to the Recipe it will just be statically displayed in the Recipe view. Adding properties to a Foods will allow Tandoor to calculate the properties for all the Ingredients in a Recipe based on the Foods and their respective Units and Amounts.",
        "When enabled on a food, its children can stand in for it in recipes. For example, if \"Citrus\" has substitute children enabled, a recipe calling for \"Citrus\" will accept \"Lemon\" or \"Lime\".",
        "When enabled, items at the same level (sharing a parent) can replace each other. For example, if \"Lemon\" and \"Lime\" are siblings under \"Citrus\" with substitute siblings enabled, they can substitute for each other.",
        "When selecting a Recipe in a Meal Plan you can automatically add its ingredients to the shopping list. You can also manually add more entries through the shopping tab in the Meal Plan editor. When deleting a Meal Plan all Shopping List Entries associated with that Meal Plan are deleted as well. When changing the number of servings in a Meal Plan the Servings of the connected Recipe in the Shopping list are automatically changed as well.",
        "While everyone can access all recipes by default, Books, Shopping Lists and Mealplans are not shared by default. You can share them with other members of your space using the settings.",
        "You can add inidivitual Foods (including non Food items of course) or whole recipes to your shopping list. By default only you can see the entries you make, by going to the settings you can share them with other users and they can share them with you.",
        "You can also define a time that is used for sorting and calendar integration.",
        "You can assign Supermarket Categories to your Foods, either through the Food Editor or directly by clicking on a Shopping List Entry, to automatically sort the list according to the Category Order defined in the Supermarket.",
        "You can create and be a member of multiple spaces. Switch between them freely using the navigation or space settings. Depending on the permission configured by the space owner you might not have access to all features of a space.",
        "You can use saved search filters to automatically create recipe books.",
        "You first need to create the Property Types that you need (e.g. Carbohydrates, Sugar, Price, Points, ..). Setting the FDC ID for a Property Type allows Tandoor to connect your custom Property Type to a property in the FDC database. You can then go to a Food, set its FDC ID and Tandoor can automatically pull the properties you want from the FDC database.",
    ]},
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
