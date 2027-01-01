import {describe, expect, it} from 'vitest'
import {cssUrl, safeHref} from '@/utils/url_utils'

describe('safeHref', () => {
    it.each(['http://example.test/a', 'HTTPS://example.test/a?b=1#c', '  https://example.test/a'])('gives back a web address as it is written: %s', url => {
        expect(safeHref(url)).toBe(url)
    })

    it.each(['javascript:alert(1)', ' JavaScript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<p>x</p>', 'vbscript:x', '//example.test/a', '/recipe/1', 'example.test', ''])('gives nothing for anything else: %j', url => {
        expect(safeHref(url)).toBeUndefined()
    })

    it('gives nothing for a missing address', () => {
        expect(safeHref(undefined)).toBeUndefined()
        expect(safeHref(null)).toBeUndefined()
    })
})

describe('cssUrl', () => {
    it('quotes an ordinary address as it is', () => {
        expect(cssUrl('/media/a%20b.jpg?x=1&y=(2)')).toBe('url("/media/a%20b.jpg?x=1&y=(2)")')
    })

    it('keeps an address that has a quote or a backslash inside the quotes', () => {
        expect(cssUrl('a") , url("b')).toBe('url("a\\") , url(\\"b")')
        expect(cssUrl('a\\')).toBe('url("a\\\\")')
    })

    it('writes a line break as a CSS escape, since a string cannot hold one', () => {
        expect(cssUrl('a\nb\r\fc')).toBe('url("a\\a b\\d \\c c")')
    })
})
