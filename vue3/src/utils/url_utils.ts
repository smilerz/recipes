/**
 * What an address that somebody typed or imported goes through before the app uses it (guarded by __tests__/sinks.test.ts).
 */

/** the address as it is when it is a web address (http or https, as the server accepts), else nothing: for a bound href */
export function safeHref(url: string | null | undefined): string | undefined {
    return url != null && /^\s*https?:\/\//i.test(url) ? url : undefined
}

/** `url("...")` for a style: a quote, a backslash or a line break in the address stays part of the address */
export function cssUrl(address: string): string {
    const escaped = Array.from(address, char => {
        if (char === '"' || char === '\\') return '\\' + char
        if (char === '\n' || char === '\r' || char === '\f') return '\\' + char.charCodeAt(0).toString(16) + ' '
        return char
    }).join('')
    return 'url("' + escaped + '")'
}
