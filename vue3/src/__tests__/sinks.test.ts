/**
 * The places where a string can become markup, code, a link target or a style, or where something is loaded from elsewhere: each one is
 * listed in EXCEPTIONS as it is written, with the reason, or it is not there. A new one fails, a second one in a listed file fails, a listed
 * one whose expression changed fails (it has to be read again), and a listed one that is gone fails.
 *
 * Heuristics over the text, not a parser. Not seen: a sink inside a library (the markdown editor draws its own preview), a name reached
 * another way (`const write = document.write`, `{[key]: value}`, the shorthand `{href}`, `v-bind="attributes"` built elsewhere), and a
 * change to a function that a listed expression calls.
 */
import {describe, expect, it} from 'vitest'

const sources = import.meta.glob(['../**/*.{vue,ts,js}', '!../__tests__/**', '!../openapi/**'], {query: '?raw', import: 'default', eager: true}) as Record<string, string>
const relative = (key: string) => key.replace(/^\.\.\//, '')

/** the text without the commented-out markup of the template (cut out by position: a <!-- in a script string hides nothing) */
function withoutTemplateComments(text: string): string {
    const start = text.indexOf('<template>')
    const end = text.lastIndexOf('</template>')
    if (start < 0 || end < start) return text
    let template = text.slice(start, end)
    for (let open = template.indexOf('<!--'); open >= 0; open = template.indexOf('<!--')) {
        const close = template.indexOf('-->', open + 4)
        if (close < 0) break
        template = template.slice(0, open) + template.slice(close + 3)
    }
    return text.slice(0, start) + template + text.slice(end)
}

const oneLine = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')
const OPENERS = '([{'
const CLOSERS = ')]}'

/** the expression that starts at `from`: up to a comma, semicolon, line end or closing bracket that is not its own */
function expressionAt(text: string, from: number): string {
    let depth = 0
    let quote = ''
    let i = from
    for (; i < text.length; i++) {
        const char = text[i]!
        if (quote) {
            if (char === '\\') i++
            else if (char === quote) quote = ''
        } else if (char === '\'' || char === '"' || char === '`') quote = char
        else if (OPENERS.includes(char)) depth++
        else if (CLOSERS.includes(char)) {
            if (depth === 0) break
            depth--
        } else if (depth === 0 && (char === ',' || char === ';' || char === '\n')) break
    }
    return oneLine(text.slice(from, i))
}

const matches = (text: string, pattern: RegExp) => [...text.matchAll(pattern)]
/** each match with the expression that follows it */
const followed = (text: string, pattern: RegExp) => matches(text, pattern).map(m => `${oneLine(m[0])} ${expressionAt(text, m.index! + m[0].length)}`)
/** from `from`, just inside an opening bracket, up to the bracket that closes it (brackets are counted, quotes are not read) */
function upToClose(text: string, from: number): string {
    let depth = 0
    let i = from
    for (; i < text.length; i++) {
        if (text[i] === '(') depth++
        else if (text[i] === ')' && depth-- === 0) break
    }
    return text.slice(from, i)
}

/** is `expression` one call of `name`, with nothing after it? */
function isCallOf(expression: string, name: string): boolean {
    if (!expression.startsWith(name + '(')) return false
    let depth = 0
    for (let i = name.length; i < expression.length; i++) {
        if (expression[i] === '(') depth++
        else if (expression[i] === ')' && --depth === 0) return i === expression.length - 1
    }
    return false
}

const SAFE_HREF_IMPORT = /import\s*\{[^}]*\bsafeHref\b[^}]*\}\s*from\s*["']@\/utils\/url_utils(?:\.ts)?["']/

/** a link target that cannot be a javascript: or data: address, whatever the data says */
function isSafeTarget(expression: string, text: string): boolean {
    if (isCallOf(expression, 'safeHref')) return SAFE_HREF_IMPORT.test(text)
    return isCallOf(expression, 'getDjangoUrl') || isCallOf(expression, 'useDjangoUrls().getDjangoUrl')
        // an address whose site is written in the source
        || /^'https:\/\/[\w.-]+\/[^']*'(?: \+ [\w.]+)*$/.test(expression)
        || /^`https:\/\/[\w.-]+\/[^`]*`$/.test(expression)
}

type Rule = {name: string, advice: string, find: (text: string) => string[]}

const RULES: Rule[] = [
    {
        name: 'markup made from a string',
        advice: 'write text ({{ }}), not v-html or innerHTML: a string that somebody typed or imported runs as markup there',
        find: text => [
            ...matches(text, /(?<![\w-])(?:v-html|(?::|v-bind:)(?:inner-?html|srcdoc)(?:\.prop)?)=(?:"[^"]*"|'[^']*')/gi).map(m => oneLine(m[0])),
            // also `.innerHTML="x"`, the template's other way to set the property
            ...followed(text, /(?<![\w:-])(?:innerHTML|outerHTML|srcdoc)\s*(?:\+?=(?!=)|:)/g),
            ...followed(text, /\b(?:insertAdjacentHTML|document\.write(?:ln)?|createContextualFragment|setHTMLUnsafe)\s*\(/g),
        ],
    },
    {
        name: 'code compiled at run time',
        advice: 'do not build a component template, a function or a script from a string',
        find: text => [
            ...matches(text, /(?<![\w.$-])template\s*:\s*(?!\s|string\b)/g).map(m => {
                const from = m.index! + m[0].length
                const end = text[from] === '`' ? text.indexOf('`', from + 1) : -1
                return `template: ${end > from ? oneLine(text.slice(from, end + 1)) : expressionAt(text, from)}`
            }),
            ...followed(text, /(?<![\w.$])(?:eval|compile|new Function)\s*\(/g),
        ],
    },
    {
        name: 'a frame without a sandbox or a title',
        advice: 'an <iframe> has a sandbox (what it may do) and a title (what a screen reader calls it)',
        find: text => [
            // a tag, not a type (`ref<object | null>`): nothing is written against the <, and an attribute or the end follows the name
            ...matches(text, /(?<![\w$])<(?:iframe|object|embed)(?=\s+[\w:@#-]|\s*\/?>)(?:"[^"]*"|'[^']*'|[^>"'])*>/g)
                .filter(m => !/(?<![\w-]):?sandbox(?=[\s=/>])/.test(m[0]) || !/(?<![\w-]):?title=/.test(m[0]))
                .map(m => oneLine(m[0])),
            ...matches(text, /(?:createElement|\bh)\(\s*["'`](?:iframe|object|embed)["'`]/g).map(m => oneLine(m[0])),
        ],
    },
    {
        name: 'a link to an address that is not checked',
        advice: 'an address from data goes through safeHref() (utils/url_utils): a javascript: address in a link runs as the person who clicks it',
        find: text => {
            const targets = [
                ...matches(text, /(?<![\w-])(?::|v-bind:)(?:xlink:)?(?:href|action|formaction)(?:\.\w+)?=(?:"([^"]*)"|'([^']*)')/g)
                    .map(m => ({how: 'href', expression: oneLine(m[1] ?? m[2]!)})),
                ...matches(text, /(?<![\w.$?:-])["']?href["']?\s*:(?!\s*(?:String\b|string\b|\{))\s*/g)
                    .map(m => ({how: 'href:', expression: expressionAt(text, m.index! + m[0].length)})),
                ...matches(text, /(?:\.href\s*=(?!=)|\b(?:window|document)\.location\s*=(?!=)|\b(?:window\.open|location\.(?:assign|replace))\s*\(|\bsetAttribute\(\s*["'](?:href|action)["']\s*,)\s*/g)
                    .map(m => ({how: oneLine(m[0]), expression: expressionAt(text, m.index! + m[0].length)})),
            ]
            return targets.filter(t => !isSafeTarget(t.expression, text)).map(t => `${t.how} ${t.expression}`)
        },
    },
    {
        name: 'an address put into a CSS url()',
        advice: 'use cssUrl() (utils/url_utils): a quote in the address would otherwise end the url() and start another',
        find: text => matches(text, /(?<![\w$])url\(/g)
            .map(m => upToClose(text, m.index! + m[0].length))
            .filter(inside => /\$\{|["'`]\s*\+|\+\s*["'`]/.test(inside))
            .map(inside => oneLine(`url(${inside})`)),
    },
    {
        name: 'a script element, or code from another site',
        advice: 'the app and its bookmarklet run only what is built into it: import it, do not load it from an address',
        find: text => matches(text,
            /(?:createElement|\bh)\(\s*["'`]script["'`]|(?:\.src\s*=|\bimportScripts\s*\(|\bimport\s*\(|\bimport(?=\s*["'`])|<script\b[^>]*?\bsrc=|\bfrom)\s*["'`](?:https?:)?\/\/[^"'`\n]*/g).map(m => oneLine(m[0])),
    },
]

type Exception = {found: string[], reason: string}
const AMOUNT = 'amount only: calculateFoodAmount builds its markup from numbers alone (number_utils_amounts.test.ts); whether to draw text nodes instead is Q2'
const SERVER_FILE = 'the file\'s download address, which the server builds (a read-only field of the serializer)'
const ROUTER = 'an address of the app\'s own router'
const EXCEPTIONS: Record<string, Record<string, Exception>> = {
    'markup made from a string': {
        'components/display/IngredientsTable.vue': {reason: AMOUNT, found: Array(2).fill('v-html="calculateFoodAmount(i.amount, props.ingredientFactor, useUserPreferenceStore().userSettings.useFractions)"')},
        'components/display/RecipeShoppingPreview.vue': {reason: AMOUNT, found: ['v-html="calculateFoodAmount(item.entry!.amount, entryFactor(item.entry!), useUserPreferenceStore().userSettings.useFractions)"']},
        'components/display/ScalableNumber.vue': {reason: AMOUNT, found: ['v-html="calculateAmount(number!)"']},
    },
    'code compiled at run time': {
        'components/display/Instructions.vue': {
            reason: 'the instructions_markdown of a step, cleaned by the server (render_instructions: tag and attribute allow-list, every brace removed; test_template_helper.py)',
            found: ['template: ` <div>${this.instructions_html}</div>`'],
        },
        'components/inputs/StepMarkdownEditor.vue': {
            reason: 'not a Vue template: the text that is put into the step\'s markdown, which the server renders in its Jinja sandbox',
            found: ['template: `{{ ingredients[${index}] }}{# ${ingredient.food.name} #}`'],
        },
    },
    'a frame without a sandbox or a title': {
        'components/display/ExternalRecipeViewer.vue': {
            reason: 'NOT JUDGED (Q2): titled, no sandbox; it frames the server\'s own PDF viewer page, and what a sandbox would break there needs a browser to find out',
            found: ['<iframe width="100%" height="700px" :src="externalUrl" :title="$t(\'ExternalRecipe\')" v-if="isPdf">'],
        },
    },
    'a link to an address that is not checked': {
        'apps/tandoor/Tandoor.vue': {reason: 'the entries of useNavigation, whose addresses this rule reads there', found: ['href item.href', 'href: item.href', 'href: item.href']},
        'assets/bookmarklet_v3.js': {
            reason: 'NOT JUDGED (Q2): it opens the address kept in the other site\'s localStorage, which that site\'s scripts can write (audit c264)',
            found: ['window.open( redirect.concat(\'?bookmarklet_import=\', JSON.parse(xhr.response).id)'],
        },
        'components/dialogs/ImportTandoorDialog.vue': {reason: 'tandoor.dev, written in the script, with this page\'s address as its query', found: ['href hostedImportUrl']},
        'components/dialogs/MealPlanIcalDialog.vue': {reason: 'this site\'s own origin and iCal path (getFullUrl) with the token the server made', found: ['href icalUrl']},
        'components/dialogs/ShoppingExportDialog.vue': {reason: 'a data:text address made on the line above, percent-encoded, to save the export as a file', found: ['setAttribute("href", data']},
        'components/display/DatabaseLinkCol.vue': {reason: 'passes on its href prop; this rule reads what its callers bind', found: ['href props.href']},
        'components/display/HelpView.vue': {reason: 'the translation site, written in weblateUrl, with a file name from the app\'s own list', found: ['href weblateUrl(lang.filename)']},
        'components/display/MealPlanAgendaList.vue': {reason: ROUTER, found: ['href recipeHref(entry.plan)']},
        'components/display/MealPlanCalendarItem.vue': {reason: ROUTER, found: ['href recipeHref']},
        'components/display/RecipeCard.vue': {reason: ROUTER, found: ['window.open( routeData.href']},
        'components/display/StepView.vue': {reason: SERVER_FILE, found: ['href step.file.fileDownload']},
        'components/inputs/UserFileField.vue': {reason: SERVER_FILE, found: ['href model?.fileDownload']},
        'components/model_editors/UserFileEditor.vue': {reason: SERVER_FILE, found: ['href editingObj.fileDownload']},
        'components/settings/ExportDataSettings.vue': {reason: 'a blob: address made on the line above from data the app wrote, to save a file', found: ['.href = url']},
        'pages/PropertyEditorPage.vue': {reason: 'the FoodData Central site, written in fdcFoodUrl, with a food number', found: ['href fdcFoodUrl(ingredient.food.fdcId)']},
        'pages/RecipeImportPage.vue': {
            reason: 'helpUrl is from the app\'s list of importers; bookmarkletContent is a javascript: address on purpose, built from this site\'s addresses and a token the server made',
            found: ['href i.helpUrl', 'href bookmarkletContent'],
        },
        'utils/chunk_reload_utils.ts': {reason: 'the route being navigated to, or the page as it is', found: ['location.assign( to?.fullPath ?? window.location.href']},
        'utils/fdc.ts': {reason: 'the FoodData Central site, written in fdcFoodUrl, with a food number', found: ['window.open( fdcFoodUrl(fdcId)']},
    },
    'an address put into a CSS url()': {
        'utils/url_utils.ts': {reason: 'cssUrl itself, which escapes the address first (url_utils.test.ts)', found: ['url("\' + escaped + \'")']},
    },
    'a script element, or code from another site': {
        'pages/RecipeImportPage.vue': {reason: 'the bookmarklet\'s own text: it adds this site\'s built script to the page it is clicked on', found: ['createElement("script"']},
    },
}

/** what is there and what is listed, per file, as sorted lists: equal, or the test says which differ */
function compare(rule: Rule, files: Record<string, string>) {
    const found: Record<string, string[]> = {}
    for (const [path, text] of Object.entries(files)) {
        const hits = rule.find(withoutTemplateComments(text))
        if (hits.length) found[path] = hits.sort()
    }
    const listed = Object.fromEntries(Object.entries(EXCEPTIONS[rule.name] ?? {}).map(([path, e]) => [path, [...e.found].sort()]))
    return {found, listed}
}

describe('unsafe sinks', () => {
    const all = Object.fromEntries(Object.entries(sources).map(([key, text]) => [relative(key), text]))

    it.each(RULES.map(rule => [rule.name, rule] as const))('%s: only what is listed', (_name, rule) => {
        const {found, listed} = compare(rule, all)
        expect(found, rule.advice).toEqual(listed)
    })

    it('gives every exception a reason, under the name of a rule', () => {
        expect(Object.keys(EXCEPTIONS).filter(name => !RULES.some(rule => rule.name === name))).toEqual([])
        for (const [path, exception] of Object.values(EXCEPTIONS).flatMap(Object.entries)) {
            expect(exception.reason.length, `${path} is listed without a reason`).toBeGreaterThan(15)
        }
    })
})

const tpl = (body: string) => `<template>${body}</template>`
const script = (body: string) => `<script setup lang="ts">\n${body}\n</script>`
const SAFE_IMPORT = 'import {safeHref} from "@/utils/url_utils"'

/** violations of each rule and how many it must count, and the nearest text that keeps it */
const FIXTURES: Record<string, {bad: string, found: number, good: string}> = {
    'markup made from a string': {
        bad: tpl('<div v-html="x"></div><div :innerHTML="y"></div><iframe :srcdoc="z"></iframe><div .innerHTML="w"></div>')
            + script('el.innerHTML = a\nel.outerHTML += b\nh("div", {innerHTML: c})\nel.insertAdjacentHTML("beforeend", d)\ndocument.write(e)'),
        found: 9,
        good: tpl('<!-- <div v-html="x"></div> --><div>{{ x }}</div>') + script('const a = document.documentElement.outerHTML\nif (el.innerHTML === "") go()'),
    },
    'code compiled at run time': {
        bad: script('defineComponent({template: `<div>${x}</div>`})\ndefineComponent({template: html})\neval(x)\nnew Function(y)\ncompile(z)'),
        found: 5,
        good: script('type T = {template: string}\nretrieval(x)\nrecompile(y)') + tpl('<v-btn></v-btn>'),
    },
    'a frame without a sandbox or a title': {
        bad: tpl('<iframe src="a"></iframe><iframe title="t" :src="b"></iframe><iframe sandbox :src="c"></iframe><embed src="d">') + script('document.createElement("iframe")'),
        found: 5,
        good: tpl('<iframe sandbox="allow-scripts" title="t" :src="a"></iframe><iframe :sandbox="s" :title="t"></iframe>'),
    },
    'a link to an address that is not checked': {
        bad: tpl('<a :href="food.url"></a><a v-bind:href="safe || food.url"></a><form :action="x"></form><v-list v-bind="{href: item.link}"></v-list>'
            + '<a :href="getDjangoUrl(\'a\') && x"></a><a :href="\'https://\' + host"></a><a :href="safeHref(x)"></a>')
            + script('window.open(x)\nel.href = y\nlocation.assign(z)\nel.setAttribute("href", w)\nwindow.location = v'),
        found: 12,
        good: tpl('<a :href="safeHref(food.url)"></a><a href="https://example.test/"></a><a :href="useDjangoUrls().getDjangoUrl(`x/${id}`)"></a>'
            + '<a :href="`https://example.test/${id}`"></a><a :href="\'https://example.test/?url=\' + location.href"></a>')
            + script(SAFE_IMPORT + '\nconst props = defineProps({href: {type: String}})\nif (location.href === x) go()'),
    },
    'an address put into a CSS url()': {
        bad: script('a = `url("${x}")`\nb = `url(${y})`\nc = "url(\'" + z + "\')"') + tpl('<div :style="\'background: url(\' + w + \')\'"></div>')
            // the value further inside the url()
            + script('d = `url(/media/${id}.jpg)`\ne = "url(\'/media/" + v + "\')"\nf = `url(\n  ${u}\n)`'),
        found: 7,
        good: script('a = cssUrl(x)\nb = "url(data:font/woff;base64,AA+/b)"\nc = "url(#a)" + x\nd = `url(/media/a(1).jpg) ${size}`\ne = getUrl("a" + x)'),
    },
    'a script element, or code from another site': {
        bad: script('document.createElement("script")\ns.src = "https://cdn.test/a.js"\ns.src = "//cdn.test/b.js"\nimport("https://cdn.test/c.js")\nimportScripts("https://cdn.test/d.js")\nimport e from "https://cdn.test/e.js"\nimport "https://cdn.test/f.js"\nimport\'//cdn.test/g.js\''),
        found: 8,
        good: script('import a from "@/assets/a.js?url"\nimg.src = "/media/a.jpg"\nimport("@/pages/A.vue")'),
    },
}

describe('each sink rule', () => {
    it('has a fixture', () => {
        expect(Object.keys(FIXTURES).sort()).toEqual(RULES.map(rule => rule.name).sort())
    })

    it.each(RULES.map(rule => [rule.name, rule] as const))('fires on %s, and not on text that keeps it', (name, rule) => {
        const {bad, found, good} = FIXTURES[name]!
        expect(rule.find(withoutTemplateComments(bad))).toHaveLength(found)
        expect(rule.find(withoutTemplateComments(good))).toEqual([])
    })

    it('tells a second sink, a changed one and a gone one from the one that is listed', () => {
        const rule = RULES[0]!
        const path = 'components/display/ScalableNumber.vue'
        const found = (template: string) => compare(rule, {[path]: tpl(template)}).found[path]
        const listed = EXCEPTIONS[rule.name]![path]!.found
        expect(found('<i v-html="calculateAmount(number!)"></i>')).toEqual(listed)
        expect(found('<i v-html="calculateAmount(number!)"></i><i v-html="note"></i>')).not.toEqual(listed)
        expect(found('<i v-html="note"></i>')).not.toEqual(listed)
        expect(found('<i>{{ note }}</i>')).toBeUndefined()
    })
})
