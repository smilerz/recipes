/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first).
 * ShoppingExportDialog: renders the visible shopping list as a markdown list, markdown table or CSV, to copy or download.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createMemoryHistory, createRouter} from 'vue-router'
import {makeUserPreference} from '@/__tests__/factories'

const entriesByGroup = vi.hoisted(() => [] as any[])
vi.mock('@/stores/ShoppingStore', async (importOriginal) => ({...(await importOriginal<any>()), useShoppingStore: () => ({entriesByGroup, UNDEFINED_CATEGORY: 'UNDEFINED'})}))

import ShoppingExportDialog from '@/components/dialogs/ShoppingExportDialog.vue'

const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})
const entry = (amount: number, food: string, unit?: string, over: Record<string, any> = {}) => ({amount, food: {name: food}, unit: unit ? {name: unit} : undefined, shoppingLists: [], ...over})
const group = (name: string, ...entries: any[]) => ({name, foods: entries.map(e => ({entries: [e]}))})

function mountDialog() {
    const prefs: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') store.userSettings = makeUserPreference({csvDelim: ';', csvPrefix: '-'}) as any
    }
    const pinia = createPinia()
    pinia.use(prefs)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
    return mount(ShoppingExportDialog, {props: {modelValue: true}, global: {plugins: [pinia, i18n, router], stubs: {VDialog: OpenDialog, BtnCopy: true}}})
}

const exported = (wrapper: ReturnType<typeof mountDialog>) => (wrapper.find('textarea').element as HTMLTextAreaElement).value
const modeButtons = (wrapper: ReturnType<typeof mountDialog>) => wrapper.findAll('.v-btn-toggle button')
const footerButton = (wrapper: ReturnType<typeof mountDialog>, text: string) => wrapper.findAll('button').find(b => b.text() === text)!

// the copy test replaces these; what was there before is put back after every test
const originals: [object, string, PropertyDescriptor | undefined][] = [
    [navigator, 'clipboard', Object.getOwnPropertyDescriptor(navigator, 'clipboard')],
    [document, 'execCommand', Object.getOwnPropertyDescriptor(document, 'execCommand')],
]
function restoreGlobals() {
    for (const [target, name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(target, name, descriptor)
        else Reflect.deleteProperty(target, name)
    }
}

describe('ShoppingExportDialog', () => {
    beforeEach(() => {
        entriesByGroup.length = 0
        entriesByGroup.push(
            group('Produce', entry(2, 'Carrot', 'kg'), entry(1, 'Leek')),
            group('Hidden', entry(5, 'Salt', 'g', {checked: true})),
            group('UNDEFINED', entry(3, 'Candle')),
        )
    })
    afterEach(() => {
        vi.restoreAllMocks()
        restoreGlobals()
    })

    it('lists visible entries per category as a markdown list, skipping checked-off ones', () => {
        const wrapper = mountDialog()

        expect(exported(wrapper)).toContain('- 2 kg Carrot\n- 1  Leek\n\nNoCategory\n- 3  Candle')
        expect(exported(wrapper)).not.toContain('Salt')
        expect(exported(wrapper)).not.toContain('Hidden')
    })

    it('exports a markdown table with a header row', async () => {
        const wrapper = mountDialog()

        await modeButtons(wrapper)[1].trigger('click')

        expect(exported(wrapper)).toBe('|Amount|Unit|Food|\n|-|-|-|\n|Produce|\n|2|kg|Carrot|\n|1||Leek|\n|NoCategory|\n|3||Candle|')
    })

    it('exports CSV using the delimiter from the user preferences', async () => {
        const wrapper = mountDialog()

        await modeButtons(wrapper)[2].trigger('click')

        expect(exported(wrapper)).toBe('Amount ; Unit ; Food\nProduce;;\n2;kg;Carrot\n1;;Leek\nNoCategory;;\n3;;Candle')
    })

    it('copies the exported text to the clipboard', async () => {
        const copied: string[] = []
        // the Clipboard API is refused here, so the copy falls back to selecting a temporary textarea
        Object.defineProperty(navigator, 'clipboard', {value: {write: vi.fn().mockRejectedValue(new Error('denied'))}, configurable: true, writable: true})
        document.execCommand = vi.fn((command: string) => { copied.push((document.querySelector('body > textarea') as HTMLTextAreaElement).value); return true })
        const wrapper = mountDialog()

        await footerButton(wrapper, 'Copy').trigger('click')

        await vi.waitFor(() => expect(document.execCommand).toHaveBeenCalledWith('copy'))
        expect(copied).toEqual([exported(wrapper)])
    })

    it('leaves the clipboard and execCommand as they were once the copy test is over', () => {
        for (const [target, name, descriptor] of originals) expect(Object.getOwnPropertyDescriptor(target, name)).toEqual(descriptor)
    })

    it('downloads the export as a markdown file, or as csv in csv mode', async () => {
        const downloads: {name: string | null, href: string | null}[] = []
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
            downloads.push({name: this.getAttribute('download'), href: this.getAttribute('href')})
        })
        const wrapper = mountDialog()

        await footerButton(wrapper, 'Download').trigger('click')
        await modeButtons(wrapper)[2].trigger('click')
        await footerButton(wrapper, 'Download').trigger('click')

        expect(downloads[0].name).toBe('Shopping_list.md')
        expect(downloads[0].href).toContain(encodeURI('Carrot'))
        expect(downloads[1].name).toBe('Shopping_list.csv')
    })

    it('starts the markdown list with the heading of the first category', () => {
        const wrapper = mountDialog()

        expect(exported(wrapper)).toMatch(/^Produce\n- 2 kg Carrot/)
    })

    it('leaves out a checked-off entry of a food that has another one still to buy', async () => {
        entriesByGroup.length = 0
        entriesByGroup.push({name: 'Dairy', foods: [{entries: [entry(1, 'Milk', 'l', {checked: true}), entry(2, 'Milk', 'cup')]}]})
        const wrapper = mountDialog()

        expect(exported(wrapper)).toBe('Dairy\n- 2 cup Milk')

        await modeButtons(wrapper)[1].trigger('click')
        expect(exported(wrapper)).toBe('|Amount|Unit|Food|\n|-|-|-|\n|Dairy|\n|2|cup|Milk|')

        await modeButtons(wrapper)[2].trigger('click')
        expect(exported(wrapper)).toBe('Amount ; Unit ; Food\nDairy;;\n2;cup;Milk')
    })
})
