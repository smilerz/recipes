/**
 * UserFileField — server-driven search table contract.
 *
 * The file picker's Search tab must paginate on the server (page / pageSize /
 * query) so users with >50 UserFiles can find files beyond the first page.
 * Prior behavior fetched the first 50 and filtered client-side.
 */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import * as components from 'vuetify/components'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (imp) => ({
    ...(await imp<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

import UserFileField from '@/components/inputs/UserFileField.vue'

function okResponse(results: any[] = [], count = 0) {
    return {results, count, next: null, previous: null}
}

function mountField() {
    const pinia = createPinia()
    const i18n = createI18n({
        legacy: false, locale: 'en',
        messages: {en: {
            Files: 'Files', Preview: 'Preview', New: 'New', Search: 'Search',
            Name: 'Name', created_on: 'Created', created_by: 'By',
            'Quick actions': 'Quick actions', select_file: 'Select file',
            Save: 'Save', Cancel: 'Cancel', Close: 'Close', Crop: 'Crop',
            Download: 'Download', Remove: 'Remove', Delete: 'Delete',
        }},
        missingWarn: false, fallbackWarn: false,
    })
    return mount(UserFileField, {
        global: {
            plugins: [pinia, i18n],
            stubs: {
                ImageEditor: {template: '<div class="stub-image-editor" />'},
            },
        },
    })
}

describe('UserFileField server-driven Search tab', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiUserFileList.mockResolvedValue(okResponse([], 0))
    })

    it('opens the dialog and loads files with pagination args', async () => {
        const w = mountField()
        w.vm.dialog = true
        await flushPromises()

        expect(apiMock.apiUserFileList).toHaveBeenCalled()
        const call = apiMock.apiUserFileList.mock.calls.at(-1)![0]
        expect(call).toMatchObject({page: expect.any(Number), pageSize: expect.any(Number)})
    })

    it('passes query to the API when the search input changes', async () => {
        const w = mountField()
        w.vm.dialog = true
        await flushPromises()
        apiMock.apiUserFileList.mockClear()

        w.vm.tableSearch = 'chicken'
        await flushPromises()

        expect(apiMock.apiUserFileList).toHaveBeenCalled()
        const call = apiMock.apiUserFileList.mock.calls.at(-1)![0]
        expect(call).toMatchObject({query: 'chicken', page: 1})
    })

    it('passes updated page/pageSize when the table emits update:options', async () => {
        const w = mountField()
        w.vm.dialog = true
        await flushPromises()
        apiMock.apiUserFileList.mockClear()

        w.vm.loadItems({page: 3, itemsPerPage: 25, sortBy: [], search: ''} as any)
        await flushPromises()

        expect(apiMock.apiUserFileList).toHaveBeenCalled()
        const call = apiMock.apiUserFileList.mock.calls.at(-1)![0]
        expect(call).toMatchObject({page: 3, pageSize: 25})
    })

    it('stores items-length from the server response for v-data-table-server', async () => {
        apiMock.apiUserFileList.mockResolvedValueOnce(okResponse([{id: 1, name: 'a'}], 699))
        const w = mountField()
        w.vm.dialog = true
        await flushPromises()

        expect(w.vm.itemCount).toBe(699)
        expect(w.vm.userFiles).toHaveLength(1)
    })
})

// regression coverage (written after the dialog moved onto DialogShell, not test-first): the tabs are the toolbar of the header,
// and what the footer offers follows the tab
describe('UserFileField dialog tabs and footer', () => {
    // shows its content only while open, like the real dialog (which teleports it)
    const DialogStub = defineComponent({inheritAttrs: false, props: ['modelValue'], setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) }})
    const file = {id: 4, name: 'Menu.pdf', fileSizeKb: 2000, preview: 'http://x/p.png', fileDownload: 'http://x/d', createdAt: new Date(2026, 0, 5), createdBy: {displayName: 'Ann'}}

    beforeEach(() => {
        resetApiMock()
        apiMock.apiUserFileList.mockResolvedValue(okResponse([], 0))
    })

    function mountOpen(modelValue: any) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Files: 'Files', Preview: 'Preview', New: 'New', Search: 'Search', Save: 'Save', Cancel: 'Cancel', Close: 'Close', Crop: 'Crop', Download: 'Download', Remove: 'Remove', Delete: 'Delete'}}, missingWarn: false, fallbackWarn: false})
        return mount(UserFileField, {props: {modelValue}, global: {plugins: [createPinia(), i18n], stubs: {VDialog: DialogStub, ImageEditor: {template: '<div class="stub-image-editor"/>'}}}})
    }
    const footerButtons = (w: ReturnType<typeof mountOpen>) => w.get('.chrome-bar--bottom').findAll('.v-btn').map(b => b.text())

    it('has its tabs in the header bar', async () => {
        const w = mountOpen(file)
        ;(w.vm as any).dialog = true
        await flushPromises()

        expect(w.get('.chrome-bar--top').findAll('.v-tab').map(t => t.text())).toEqual(['Preview', 'New', 'Search'])
    })

    it('offers Download, Crop, Remove, Delete and Close on the preview of a file, and Cancel and Save while cropping', async () => {
        const w = mountOpen(file)
        ;(w.vm as any).dialog = true
        ;(w.vm as any).tab = 'preview'
        await flushPromises()
        expect(w.get('.dialog-stub').text()).toContain('Menu.pdf')
        expect(footerButtons(w)).toEqual(['Close', 'Download', 'Crop', 'Remove', 'Delete'])

        await w.get('.chrome-bar--bottom').findAll('.v-btn')[2].trigger('click')
        await flushPromises()

        expect(footerButtons(w)).toEqual(['Cancel', 'Save'])
    })

    it('offers Cancel and Save for a new file, and Close while searching', async () => {
        const w = mountOpen(null)
        ;(w.vm as any).dialog = true
        ;(w.vm as any).tab = 'new'
        await flushPromises()
        expect(footerButtons(w)).toEqual(['Cancel', 'Save'])

        ;(w.vm as any).tab = 'search'
        await flushPromises()
        expect(footerButtons(w)).toEqual(['Close'])
    })
})

describe('UserFileField paging', () => {
    beforeEach(() => {
        resetApiMock()
        document.body.innerHTML = ''
        apiMock.apiUserFileList.mockResolvedValue(okResponse([{id: 1, name: 'a'}], 699))
    })

    it('pages the search with the shared bar, not the table\'s own footer', async () => {
        const w = mountField()
        w.vm.dialog = true
        await flushPromises()
        ;(w.vm as any).tab = 'search'
        await flushPromises()

        expect(document.body.querySelector('.v-data-table-footer')).toBeNull()
        expect(document.body.querySelector('[data-test="page-range"]')!.textContent).toBe('1-25 / 699')

        ;(document.body.querySelector('[data-test="page-next"]') as HTMLElement).click()
        await flushPromises()

        expect(apiMock.apiUserFileList.mock.calls.at(-1)![0]).toMatchObject({page: 2, pageSize: 25})
        w.unmount()
    })
})
