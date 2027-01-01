/**
 * How far a file import has come: a bar with the count of recipes imported of the total, and the server's message below it.
 */
import {describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import ImportLogViewer from '@/components/display/ImportLogViewer.vue'

const mountViewer = (importLog: Record<string, unknown>) => mount(ImportLogViewer, {props: {importLog: importLog as any}, attachTo: document.body})
const bar = (w: ReturnType<typeof mountViewer>) => w.find('[role="progressbar"]')
const message = (w: ReturnType<typeof mountViewer>) => w.find('textarea').element as HTMLTextAreaElement

describe('ImportLogViewer', () => {
    it('shows how many of the recipes are imported, as a bar and in figures, over the message of the import', () => {
        const w = mountViewer({importedRecipes: 1, totalRecipes: 4, msg: 'Soup imported', running: true})

        expect(bar(w).attributes('aria-valuenow')).toBe('25')
        expect(bar(w).text()).toBe('1 / 4')
        expect(message(w).value).toBe('Soup imported')
        expect(w.findComponent({name: 'VTextarea'}).props('loading')).toBe(true)
        w.unmount()
    })

    it('follows the import as it goes on, and stops loading once it has ended', async () => {
        const w = mountViewer({importedRecipes: 1, totalRecipes: 4, msg: 'Soup imported', running: true})

        await w.setProps({importLog: {importedRecipes: 4, totalRecipes: 4, msg: 'Done', running: false} as any})

        expect(bar(w).attributes('aria-valuenow')).toBe('100')
        expect(bar(w).text()).toBe('4 / 4')
        expect(message(w).value).toBe('Done')
        expect(w.findComponent({name: 'VTextarea'}).props('loading')).toBe(false)
        w.unmount()
    })

    it.each([[{}], [{totalRecipes: 4}], [{importedRecipes: 1}]])('shows nothing before the counts of the import are known: %o', (importLog) => {
        const w = mountViewer({msg: 'Starting', running: true, ...importLog})

        expect(bar(w).exists()).toBe(false)
        expect(w.find('textarea').exists()).toBe(false)
        w.unmount()
    })
})
