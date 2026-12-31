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

const {createOrUpdateUserFile, updateUserFileCropData, addError, addPreparedMessage} = vi.hoisted(() => ({
    createOrUpdateUserFile: vi.fn(), updateUserFileCropData: vi.fn(), addError: vi.fn(), addPreparedMessage: vi.fn(),
}))
vi.mock('@/composables/useFileApi', () => ({useFileApi: () => ({createOrUpdateUserFile, updateUserFileCropData})}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError, addPreparedMessage})}))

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
        ;(w.vm as any).tab = 'search'
        await flushPromises()
        apiMock.apiUserFileList.mockClear()

        w.findComponent({name: 'VDataTableServer'}).vm.$emit('update:options', {page: 3, itemsPerPage: 50, sortBy: [], search: ''})
        await flushPromises()

        // (the table itself may then report again, as it does when its page size changes)
        expect(apiMock.apiUserFileList.mock.calls[0]).toEqual([{page: 3, pageSize: 50}])
        w.unmount()
    })

    it('gives the table the files and the total the server answered with', async () => {
        apiMock.apiUserFileList.mockResolvedValue(okResponse([{id: 1, name: 'a'}], 699))
        const w = mountField()
        w.vm.dialog = true
        await flushPromises()
        ;(w.vm as any).tab = 'search'
        await flushPromises()

        const table = w.findComponent({name: 'VDataTableServer'})
        expect(table.props('itemsLength')).toBe(699)
        expect(table.props('items')).toEqual([{id: 1, name: 'a'}])
        expect(table.findAll('tbody tr').map(row => row.findAll('td')[2].text())).toEqual(['a'])
        w.unmount()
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
        const download = w.get('.chrome-bar--bottom').findAll('.v-btn')[1]
        expect(download.attributes('href')).toBe('http://x/d')
        expect(download.attributes('target')).toBe('_blank')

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

describe('UserFileField actions', () => {
    const DialogStub = defineComponent({inheritAttrs: false, props: ['modelValue'], setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) }})
    const picked = new File(['abc'], 'holiday.photo.png', {type: 'image/png'})
    const editor = {file: null as File | null, crop: {x: 1, y: 2, width: 30, height: 40} as object | null, reset: vi.fn(), confirm: vi.fn()}
    const EditorStub = defineComponent({
        props: ['imageSrc', 'existingCropData', 'allowedExtensions'],
        emits: ['file-selected'],
        setup(_, {expose}) {
            expose({reset: editor.reset, confirm: editor.confirm, extractCropData: () => editor.crop, getFile: () => editor.file})
            return () => h('div', {class: 'stub-image-editor'})
        },
    })
    const file = {id: 4, name: 'Menu.pdf', preview: 'http://x/p.png', fileDownload: 'http://x/d', cropData: {x: 9, y: 9, width: 20, height: 20}}

    beforeEach(() => {
        resetApiMock()
        apiMock.apiUserFileList.mockResolvedValue(okResponse([], 0))
        editor.file = picked
        editor.crop = {x: 1, y: 2, width: 30, height: 40}
        editor.reset.mockReset()
        createOrUpdateUserFile.mockReset().mockResolvedValue({id: 12, name: 'Saved'})
        updateUserFileCropData.mockReset().mockResolvedValue({...file, cropData: {x: 1}})
        addError.mockReset()
        addPreparedMessage.mockReset()
    })

    async function openDialog(modelValue: any, props: Record<string, unknown> = {}) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Save: 'Save', Remove: 'Remove', Crop: 'Crop', select_file: 'Select file', Name: 'Name'}}, missingWarn: false, fallbackWarn: false})
        const w = mount(UserFileField, {props: {modelValue, ...props}, global: {plugins: [createPinia(), i18n], stubs: {VDialog: DialogStub, ImageEditor: EditorStub}}})
        await w.get('.v-card').trigger('click')
        await flushPromises()
        return w
    }
    const footer = async (w: Awaited<ReturnType<typeof openDialog>>, label: string) => {
        await w.get('.chrome-bar--bottom').findAll('.v-btn').find(b => b.text() === label)!.trigger('click')
        await flushPromises()
    }
    const isOpen = (w: Awaited<ReturnType<typeof openDialog>>) => w.find('.chrome-bar--bottom').exists()

    it('Remove empties the field and moves on to the New tab', async () => {
        const w = await openDialog(file)

        await footer(w, 'Remove')

        expect(w.emitted('update:modelValue')).toEqual([[null]])
        await w.setProps({modelValue: null})
        await flushPromises()
        expect((w.vm as any).tab).toBe('new')
    })

    // Delete only takes the file off the field as Remove does; this asserts no more than that
    it('Delete empties the field', async () => {
        const w = await openDialog(file)

        await w.get('.chrome-bar--bottom').get('.v-btn.bg-error').trigger('click')
        await flushPromises()

        expect(w.emitted('update:modelValue')).toEqual([[null]])
    })

    it('takes the file picked from the search results and shows its preview', async () => {
        const found = {id: 30, name: 'Found.png', createdAt: new Date(2026, 0, 5)}
        apiMock.apiUserFileList.mockResolvedValue(okResponse([found], 1))
        const w = await openDialog(null)
        ;(w.vm as any).tab = 'search'
        await flushPromises()

        await w.get('[aria-label="Select"]').trigger('click')
        await flushPromises()

        expect(w.emitted('update:modelValue')).toEqual([[found]])
        expect((w.vm as any).tab).toBe('preview')
    })

    it('saves a new crop of the file with the stored one as its start, and closes', async () => {
        const w = await openDialog(file)
        await footer(w, 'Crop')
        const recrop = w.findAllComponents(EditorStub).find(e => e.props('imageSrc'))!
        expect(recrop.props('existingCropData')).toEqual(file.cropData)

        await footer(w, 'Save')

        expect(updateUserFileCropData.mock.calls).toEqual([[4, {x: 1, y: 2, width: 30, height: 40}]])
        expect(w.emitted('update:modelValue')).toEqual([[{...file, cropData: {x: 1}}]])
        expect(isOpen(w)).toBe(false)
    })

    it('keeps the crop open when saving it fails', async () => {
        const failure = new Error('boom')
        updateUserFileCropData.mockRejectedValue(failure)
        const w = await openDialog(file)
        await footer(w, 'Crop')

        await footer(w, 'Save')

        expect(addError.mock.calls.map(c => c[1])).toEqual([failure])
        expect(w.emitted('update:modelValue')).toBeUndefined()
        expect(isOpen(w)).toBe(true)
    })

    it.each([
        ['the typed name', 'Summer', 'Summer'],
        ['the file name without its last extension when none is typed', '', 'holiday.photo'],
    ])('uploads under %s, with the crop, then closes', async (_what, typed, saved) => {
        const w = await openDialog(null)
        await w.get('input[type="text"]').setValue(typed)

        await footer(w, 'Save')

        expect(createOrUpdateUserFile.mock.calls).toEqual([[saved, picked, undefined, {x: 1, y: 2, width: 30, height: 40}]])
        expect(w.emitted('update:modelValue')).toEqual([[{id: 12, name: 'Saved'}]])
        expect(isOpen(w)).toBe(false)
    })

    it('fills an empty name from a picked file that is no image, and leaves a typed one', async () => {
        const w = await openDialog(null)
        const name = () => (w.get('input[type="text"]').element as HTMLInputElement).value
        const select = (file_: File) => w.findComponent(EditorStub).vm.$emit('file-selected', file_, null)

        select(new File(['a'], 'recipe.pdf'))
        await flushPromises()
        expect(name()).toBe('recipe.pdf')

        select(new File(['a'], 'other.pdf'))
        await flushPromises()
        expect(name()).toBe('recipe.pdf')
    })

    it.each([['no file', null], ['an empty file', new File([], 'empty.png')]])('uploads nothing with %s, and asks for one', async (_what, chosen) => {
        editor.file = chosen
        const w = await openDialog(null)

        await footer(w, 'Save')

        expect(createOrUpdateUserFile).not.toHaveBeenCalled()
        expect(addError.mock.calls).toEqual([['CREATE_ERROR', 'Select file']])
        expect(isOpen(w)).toBe(true)
    })

    it('keeps the dialog and the typed name when the upload fails', async () => {
        const failure = new Error('boom')
        createOrUpdateUserFile.mockRejectedValue(failure)
        const w = await openDialog(null)
        await w.get('input[type="text"]').setValue('Summer')

        await footer(w, 'Save')

        expect(addError.mock.calls).toEqual([['CREATE_ERROR', failure]])
        expect((w.get('input[type="text"]').element as HTMLInputElement).value).toBe('Summer')
        expect(editor.reset).not.toHaveBeenCalled()
    })

    it('forgets the typed name and the picked file once closed', async () => {
        const w = await openDialog(null)
        await w.get('input[type="text"]').setValue('Summer')

        ;(w.vm as any).dialog = false
        await flushPromises()
        expect(editor.reset).toHaveBeenCalled()
        ;(w.vm as any).dialog = true
        await flushPromises()

        expect((w.get('input[type="text"]').element as HTMLInputElement).value).toBe('')
    })

    it('reports a file list that could not be fetched and stops loading', async () => {
        const failure = new Error('offline')
        apiMock.apiUserFileList.mockRejectedValue(failure)

        const w = await openDialog(null)

        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
        expect((w.vm as any).loading).toBe(false)
    })

    it.each([[true, false], [false, true]])('limits the upload to pictures: %s, and so takes a pdf: %s', async (imageOnly, takesPdf) => {
        const w = await openDialog(null, {imageOnly})

        expect((w.findComponent(EditorStub).props('allowedExtensions') as string[]).includes('.pdf')).toBe(takesPdf)
        expect((w.findComponent(EditorStub).props('allowedExtensions') as string[])).toContain('.png')
    })
})
