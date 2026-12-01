/** The scopes the server defines for an access token (OAUTH2_PROVIDER SCOPES), with the locale keys that name and explain them. */
export const TOKEN_SCOPES = [
    {scope: 'read', nameKey: 'TokenScopeRead', helpKey: 'TokenScopeReadHelp'},
    {scope: 'write', nameKey: 'TokenScopeWrite', helpKey: 'TokenScopeWriteHelp'},
    {scope: 'bookmarklet', nameKey: 'TokenScopeBookmarklet', helpKey: 'TokenScopeBookmarkletHelp'},
    {scope: 'mealplan', nameKey: 'TokenScopeMealplan', helpKey: 'TokenScopeMealplanHelp'},
]

export type TokenKind = 'mealplan' | 'bookmarklet' | 'api'

/**
 * What a token is for. The calendar feed and the bookmarklet each have a token of their own scope that the app makes for them;
 * everything else is an API token for a script or an app, limited to the scopes it holds.
 */
export function describeToken(scope: string | undefined): { kind: TokenKind, nameKey: string, helpKey: string, scopes: string[], replaceable: boolean } {
    const scopes = (scope ?? '').split(/\s+/).filter(Boolean)

    if (scopes.length === 1 && scopes[0] === 'mealplan') return {kind: 'mealplan', nameKey: 'CalendarFeed', helpKey: 'TokenScopeMealplanHelp', scopes, replaceable: true}
    if (scopes.length === 1 && scopes[0] === 'bookmarklet') return {kind: 'bookmarklet', nameKey: 'Bookmarklet', helpKey: 'TokenScopeBookmarkletHelp', scopes, replaceable: true}
    return {kind: 'api', nameKey: 'ApiToken', helpKey: 'ApiTokenHelp', scopes, replaceable: false}
}

/** The locale key naming a scope, or undefined for one the server does not define (it is then shown as it is). */
export function scopeNameKey(scope: string): string | undefined {
    return TOKEN_SCOPES.find(s => s.scope === scope)?.nameKey
}
