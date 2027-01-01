/**
 * The generated client is built in one place, api() in api/client.ts: what every request needs (an abort signal, error middleware) has one
 * place to go. A `new ApiApi` anywhere else fails. Nothing is listed as an exception.
 *
 * A heuristic over the text, not a parser: a comment that spells it out is counted too. Not seen: the tests and the generated code, a class
 * reached another way (`const Client = ApiApi`, `new openapi['ApiApi']()`, `Reflect.construct`), and a subclass of it.
 */
import {describe, expect, it, vi} from 'vitest'

vi.mock('@/openapi', () => ({ApiApi: class {}}))

import {api} from '@/api/client'
import {ApiApi} from '@/openapi'

const sources = import.meta.glob(['../**/*.{vue,ts,js}', '!../__tests__/**', '!../openapi/**'], {query: '?raw', import: 'default', eager: true}) as Record<string, string>
const relative = (key: string) => key.replace(/^\.\.\//, '')
const CLIENT = 'api/client.ts'

/** built directly, also as `new openapi.ApiApi`; or imported under another name, which would hide it from the first pattern */
const DIRECT = /\bnew\s+(?:[\w$]+\s*\.\s*)?ApiApi\b|\bApiApi\s+as\s+(?!ApiApi\b)(?=[\w$]+\s*[,}])/g
const find = (text: string) => [...text.matchAll(DIRECT)].map(m => m[0])

describe('the API client', () => {
    it('is built only by api()', () => {
        const found = Object.fromEntries(Object.entries(sources)
            .map(([key, text]) => [relative(key), find(text).length] as const)
            .filter(([path, count]) => count > 0 && path !== CLIENT))
        expect(found, 'call api() from @/api/client instead').toEqual({})
    })

    it('is a new one each call, of the class that @/openapi gives (so that a mock of it holds)', () => {
        const first = api()
        expect(first).toBeInstanceOf(ApiApi)
        expect(api()).not.toBe(first)
    })

    it('fires on each way of building one, and not on a type or a call of api()', () => {
        expect(find('new ApiApi()\nnew  ApiApi\nnew openapi.ApiApi()\nimport {ApiApi as Client} from "@/openapi"')).toHaveLength(4)
        expect(find('import {ApiApi} from "@/openapi"\nfunction f(client: ApiApi) {}\napi().apiFoodList()\nthis.api = api() as ApiApi & Extra\nnew ApiApiError()')).toEqual([])
    })
})
