/**
 * What a token is for, in words a person can read: the settings list names each token by its purpose and says what it can do,
 * instead of showing a bare scope string.
 */
import {describe, expect, it} from 'vitest'
import {describeToken, TOKEN_SCOPES} from '@/utils/access_token_utils'

describe('TOKEN_SCOPES', () => {
    it('defines the four scopes the server knows, each with a name and a help text', () => {
        expect(TOKEN_SCOPES.map(s => s.scope)).toEqual(['read', 'write', 'bookmarklet', 'mealplan'])
        for (const s of TOKEN_SCOPES) {
            expect(s.nameKey).toBeTruthy()
            expect(s.helpKey).toBeTruthy()
        }
    })
})

describe('describeToken', () => {
    it('calls a meal plan token the calendar feed', () => {
        expect(describeToken('mealplan')).toMatchObject({kind: 'mealplan', nameKey: 'CalendarFeed', helpKey: 'TokenScopeMealplanHelp'})
    })

    it('calls a bookmarklet token the bookmarklet', () => {
        expect(describeToken('bookmarklet')).toMatchObject({kind: 'bookmarklet', nameKey: 'Bookmarklet', helpKey: 'TokenScopeBookmarkletHelp'})
    })

    it('calls anything else an API token and lists its scopes', () => {
        expect(describeToken('read write')).toMatchObject({kind: 'api', nameKey: 'ApiToken', scopes: ['read', 'write']})
    })

    it('keeps a scope it does not know, so it is shown as it is', () => {
        expect(describeToken('read write app').scopes).toEqual(['read', 'write', 'app'])
    })

    it('treats a token that holds a link scope next to another one as a plain API token', () => {
        expect(describeToken('read mealplan').kind).toBe('api')
    })

    it('only lets the two link kinds be replaced', () => {
        expect(describeToken('mealplan').replaceable).toBe(true)
        expect(describeToken('bookmarklet').replaceable).toBe(true)
        expect(describeToken('read write').replaceable).toBe(false)
    })

    it('copes with extra spaces and an empty scope', () => {
        expect(describeToken('  read   write ').scopes).toEqual(['read', 'write'])
        expect(describeToken('').scopes).toEqual([])
    })
})
