import {afterEach, describe, expect, it, vi} from 'vitest'

describe('the import bookmarklet, run on another site\'s page', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
        localStorage.clear()
        delete (window as any).bookmarkletTandoor
    })

    it('loads nothing from anywhere and sends the page at once', async () => {
        const sent: {url: string, body: string}[] = []
        vi.stubGlobal('XMLHttpRequest', class {
            url = ''
            open(_method: string, url: string) { this.url = url }
            setRequestHeader() {}
            send(body: string) { sent.push({url: this.url, body}) }
        })
        localStorage.setItem('importURL', 'https://tandoor.example.test/api/bookmarklet-import/')
        const scripts = document.getElementsByTagName('script').length

        vi.resetModules()
        // @ts-expect-error a script that is run, not a module: it has no types
        await import('@/assets/bookmarklet_v3.js')

        expect(document.getElementsByTagName('script')).toHaveLength(scripts)
        expect(sent.map(s => s.url)).toEqual(['https://tandoor.example.test/api/bookmarklet-import/'])
        expect(JSON.parse(sent[0]!.body).html).toContain('<body')
        expect(typeof (window as any).bookmarkletTandoor).toBe('function')
    })
})
