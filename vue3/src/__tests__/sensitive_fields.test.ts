/**
 * Secrets in the frontend, as far as the sources show them:
 * - a field that edits a password, token, secret or API key is masked;
 * - a template or a table column does not show a stored one;
 * - no file has one written into it (a dev login, a token), in the app, the tests or the tool configs.
 *
 * These are heuristics over the text, by the name of the property. Failures name files and counts, never the text that matched.
 * EXCEPTIONS is a ratchet per file: more fails, and fewer fails until the number is lowered.
 */
import {describe, expect, it} from 'vitest'

const app = import.meta.glob(['../**/*.{vue,ts,js}', '!../__tests__/**', '!../openapi/**'], {query: '?raw', import: 'default', eager: true}) as Record<string, string>
/** the login rule also reads the tests and the tool configs beside src; the factories are generated data */
const everything = import.meta.glob(['../**/*.{vue,ts,js}', '../../*.{ts,js,mjs,cjs}', '../../package.json', '../../scripts/*.{js,mjs,mts,py}','!../openapi/**', '!../__tests__/factories*', '!./sensitive_fields.test.ts'], {query: '?raw', import: 'default', eager: true}) as Record<string, string>

const NAME = '(?:password|passwd|secret|token|api_?key)'
const count = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].length
/** without its HTML comments; a comment that is never closed stays, so nothing after it goes unread */
const uncommented = (text: string): string => text.split('<!--').map((part, i) => {
    if (i === 0) return part
    const end = part.indexOf('-->')
    return end < 0 ? part : part.slice(end + 3)
}).join('')

const FIELD = /<(?:v-text-field|v-textarea|v-combobox|input)\b(?:"[^"]*"|'[^']*'|[^>"'])*>/g
/** bound to a property whose own name (the last part) says it is a secret */
const BOUND_TO_SECRET = new RegExp(`(?<![\\w-])(?:v-model(?::[\\w-]+)?(?:\\.\\w+)*|:model-value)="(?:[^"]*\\.)?\\w*${NAME}\\w*!?"`, 'i')
const MASKED = /(?<![\w-])type="password"|(?<![\w-]):type="[^"]*'password'/

type Rule = {name: string, advice: string, sources: Record<string, string>, count: (text: string) => number}

const RULES: Rule[] = [
    {
        name: 'a secret in a field that shows it',
        advice: 'give the field type="password" (and autocomplete="new-password", so that the browser does not fill it with the login)',
        sources: app,
        count: text => [...uncommented(text).matchAll(FIELD)].filter(m => BOUND_TO_SECRET.test(m[0]) && !MASKED.test(m[0])).length,
    },
    {
        name: 'a stored secret on the screen',
        advice: 'do not print a token or password, or list it in a table column: show its name, and offer to copy it when it is created',
        sources: app,
        count: text => count(uncommented(text), new RegExp(`\\{\\{[^}]*\\.\\w*${NAME}\\b[^}]*\\}\\}`, 'gi'))
            + count(text, new RegExp(`\\bkey:\\s*['"](?:\\w+\\.)*\\w*${NAME}['"]`, 'gi')),
    },
    {
        name: 'a credential written into a file',
        advice: 'read it from the environment (see __tests__/smoke/login.ts); a test value that is no secret is built so that it does not look like one',
        sources: everything,
        count: text =>
            // password = '...', SMOKE_PASSWORD='...', token: "..."
            count(text, new RegExp(`(?<!['"\\w])\\w*${NAME}\\w*\\s*[:=]\\s*(['"\`])[^'"\`\\n]{4,}\\1`, 'gi'))
            // {"password": "..."}
            + count(text, new RegExp(`[{,]\\s*(['"])\\w*${NAME}\\w*\\1\\s*:\\s*(['"\`])[^'"\`\\n]{4,}\\2`, 'gi'))
            // getByLabel('Password').fill('...')
            + count(text, new RegExp(`${NAME}[^\\n]{0,40}\\.fill\\(\\s*(['"\`])[^'"\`\\n]{4,}\\1`, 'gi'))
            // password ?? '...', also inside .fill( )
            + count(text, new RegExp(`${NAME}[^\\n]{0,80}?(?:\\?\\?|\\|\\|)\\s*(['"\`])[^'"\`\\n]{4,}\\1`, 'gi'))
            // password: string = '...'
            + count(text, new RegExp(`(?<!['"\\w])\\w*${NAME}\\w*\\??\\s*:\\s*string(?:\\s*\\|\\s*(?:null|undefined))*\\s*=\\s*(['"\`])[^'"\`\\n]{4,}\\1`, 'gi'))
            // SMOKE_PASSWORD=... unquoted, as in a script line of package.json
            + count(text, /\b[A-Z_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY)[A-Z_]*=(?![\s'"`$<({\\])[^\s'"`&;]{4,}/g),
    },
]

const MASKED_BY_SERVER = 'the server sends it masked once it is 15s old (whole only for calendar and bookmarklet links, which are there to be copied)'
const FAKE_TOKEN = 'a made-up token in a mocked response'
const FAKE_LOGIN = 'made-up values that a test types into a mocked form or reads back'

const EXCEPTIONS: Record<string, Record<string, {count: number, reason: string}>> = {
    'a secret in a field that shows it': {
        'components/model_editors/AccessTokenEditor.vue': {count: 1, reason: 'a disabled field beside a copy button: a new token is read here once. ' + MASKED_BY_SERVER},
    },
    'a stored secret on the screen': {
        'components/settings/ApiSettings.vue': {count: 1, reason: MASKED_BY_SERVER},
        'types/Models.ts': {count: 1, reason: 'the AccessToken table column: ' + MASKED_BY_SERVER},
    },
    'a credential written into a file': {
        '__tests__/components/dialogs/MealPlanIcalDialog.behavior.test.ts': {count: 1, reason: FAKE_TOKEN},
        '__tests__/components/dialogs/UserSpaceCreateUserDialog.test.ts': {count: 1, reason: FAKE_LOGIN},
        '__tests__/components/display/LinkTokenDetails.test.ts': {count: 5, reason: 'message texts under keys named after tokens (RotateToken, ...), not tokens'},
        '__tests__/components/model_editors/editorSaves.test.ts': {count: 1, reason: 'a made-up API key typed into the editor'},
        '__tests__/components/settings/ApiSettings.test.ts': {count: 1, reason: FAKE_TOKEN},
        '__tests__/composables/useLinkToken.test.ts': {count: 1, reason: FAKE_TOKEN},
        '__tests__/pages/RecipeImportPage.test.ts': {count: 2, reason: FAKE_TOKEN},
        '__tests__/smoke-login.test.ts': {count: 3, reason: FAKE_LOGIN},
        'utils/access_token_utils.ts': {count: 1, reason: 'the type TokenKind: a list of kinds of link, not a token'},
    },
}

// a file beside this one is './x', one under src '../x', a config beside src '../../x'
const relative = (key: string) => key.replace(/^\.\//, '__tests__/').replace(/^(\.\.\/)+/, '')
const found = (rule: Rule) => Object.fromEntries(Object.entries(rule.sources)
    .map(([key, text]) => [relative(key), rule.count(text)] as const)
    .filter(([, n]) => n > 0))

const tpl = (body: string) => `<template>${body}</template>`
/** the samples are put together from parts, so that this file does not look like it holds a login */
const quoted = (value: string) => `'${value}'`
const FIXTURES: Record<string, {bad: string, found: number, good: string}> = {
    'a secret in a field that shows it': {
        bad: tpl('<v-text-field v-model="editingObj.password"></v-text-field><v-textarea :model-value="x.apiKey" :disabled="a > 1"></v-textarea><input v-model.trim="token"><v-text-field v-model="s.clientSecret" type="text" />'),
        found: 4,
        good: tpl('<v-text-field v-model="a.password" type="password"></v-text-field><v-text-field v-model="token" :type="show ? \'text\' : \'password\'" /><v-checkbox v-model="showPassword"></v-checkbox><v-text-field v-model="token.name"></v-text-field><!-- <input v-model="password"> -->'),
    },
    'a stored secret on the screen': {
        bad: tpl('<code>{{ at.token }}</code><p>{{ user.password || "-" }}</p>') + `const h = [{title: 'Access_Token', key: ${quoted('token')}}]`,
        found: 3,
        good: tpl('<p>{{ $t(\'Password\') }} {{ at.tokenName }}</p><!-- {{ at.token }} -->') + `const h = [{title: 'Name', key: ${quoted('name')}}]`,
    },
    'a credential written into a file': {
        bad: [
            `const password = ${quoted('abcd1234')}`,
            `SMOKE_PASSWORD=${quoted('abcd1234')}`,
            `login({"api_key": "abcd1234"})`,
            `await page.getByLabel(${quoted('Password')}).fill(${quoted('abcd1234')})`,
            // a fallback for a missing variable, a typed declaration, an unquoted variable in a script line
            `const password = process.env.PW ?? ${quoted('abcd1234')}`,
            `await page.getByLabel(${quoted('Password')}).fill(env.PW || ${quoted('abcd1234')})`,
            `const password: string = ${quoted('abcd1234')}`,
            `"smoke": "SMOKE_PASSWORD=abcd1234 playwright test"`,
        ].join('\n'),
        found: 8,
        good: [
            `const password = read(${quoted('SMOKE_PASSWORD')})`,
            `const type = show ? ${quoted('password')} : ${quoted('text')}`,
            `if (input.type === ${quoted('password')}) return`,
            `await page.getByLabel(${quoted('Password')}).fill(password)`,
            `const password = env.SMOKE_PASSWORD ?? ${quoted('')}`,
            `const token: string = read(${quoted('token')})`,
            `SMOKE_PASSWORD=$PW SMOKE_PASSWORD=<yours> yarn test:smoke`,
        ].join('\n'),
    },
}

describe('each secrets rule', () => {
    it('has a fixture, and no exception is under a name no rule has', () => {
        const names = RULES.map(rule => rule.name)
        expect(Object.keys(FIXTURES).sort()).toEqual([...names].sort())
        expect(Object.keys(EXCEPTIONS).filter(name => !names.includes(name))).toEqual([])
    })

    it.each(RULES.map(rule => [rule.name, rule] as const))('fires on %s, and not on text that keeps it', (name, rule) => {
        const {bad, found: expected, good} = FIXTURES[name]!
        expect(rule.count(bad)).toBe(expected)
        expect(rule.count(good)).toBe(0)
    })
})

describe('secrets', () => {
    it('reads the app, the smoke tests and the tool configs', () => {
        const keys = Object.keys(everything).map(relative)
        expect(keys).toEqual(expect.arrayContaining(['playwright.config.ts', '__tests__/smoke/login.ts', '__tests__/smoke/fixtures.ts', 'types/Models.ts', 'package.json', 'scripts/unused-locale-keys.mjs', 'scripts/generate-test-factories.py']))
    })

    it.each(RULES.map(rule => [rule.name, rule] as const))('has no new %s', (name, rule) => {
        const allowed = Object.fromEntries(Object.entries(EXCEPTIONS[name] ?? {}).map(([path, e]) => [path, e.count]))
        expect(found(rule), `${rule.advice}. A file with fewer than its exception: lower or remove the entry`).toEqual(allowed)
    })

    it('gives a reason for each exception', () => {
        const short = Object.values(EXCEPTIONS).flatMap(Object.entries).filter(([, e]) => e.reason.length <= 15)
        expect(short).toEqual([])
    })
})
