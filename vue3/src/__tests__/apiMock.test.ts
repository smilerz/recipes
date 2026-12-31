/**
 * The shared ApiApi mock only guards (and resets) the methods it lists. A test that attaches another one by hand gets no "unmocked
 * API call" failure, and its answer outlives resetApiMock().
 */
import {describe, expect, it, vi} from 'vitest'
import {ApiApi} from '@/openapi'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

const sources = import.meta.glob('./**/*.ts', {query: '?raw', import: 'default', eager: true}) as Record<string, string>

const real = new Set(Object.getOwnPropertyNames(ApiApi.prototype))

describe('the shared API mock', () => {
    it('lists every ApiApi method the tests use', () => {
        const used = new Set<string>()
        for (const source of Object.values(sources)) {
            for (const match of source.matchAll(/apiMock(?: as [^)]*\))?[.?!]+(api[A-Z]\w+)/g)) used.add(match[1]!)
        }

        // the scan found the tests at all
        expect(used.size).toBeGreaterThan(50)
        expect([...used].filter(name => real.has(name) && !(name in apiMock)).sort()).toEqual([])
    })

    it('lists only methods that ApiApi has', () => {
        expect(Object.keys(apiMock).filter(name => !real.has(name))).toEqual([])
    })

    it.each(['apiInventoryLogList', 'apiAutoPlanCreate', 'apiAutomationCreate', 'apiUserRetrieve'])
    ('rejects %s until a test answers it, and again after a reset', async (name) => {
        const call = () => (apiMock[name] as unknown as () => Promise<unknown>)()
        await expect(call()).rejects.toThrow(`unmocked API call: ${name}`)

        apiMock[name]!.mockResolvedValue('answered')
        await expect(call()).resolves.toBe('answered')

        resetApiMock()
        await expect(call()).rejects.toThrow(`unmocked API call: ${name}`)
    })
})
