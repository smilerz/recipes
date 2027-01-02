import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {defineComponent, h} from 'vue'
import {ErrorMessageType} from '@/stores/MessageStore'
import {mount, flushPromises} from '@vue/test-utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

const {addErrorMock} = vi.hoisted(() => ({addErrorMock: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError: addErrorMock})}))

import BatchExportDialog from '@/components/dialogs/BatchExportDialog.vue'

const RECIPE_1 = {id: 1, name: 'Soup'}
const RECIPE_2 = {id: 2, name: 'Salad'}

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(BatchExportDialog, {
        attachTo: document.body,
        props: {items: [RECIPE_1, RECIPE_2] as any, modelValue: false},
        global: {plugins: [i18n]},
    })
}

function clickButton(text: string) {
    const btn = [...document.querySelectorAll('.v-btn')].find(b => b.textContent?.includes(text)) as HTMLElement | undefined
    btn?.click()
}

describe('BatchExportDialog', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('exports the selected recipes as JSON-LD only (no format picker) and offers a download once ready', async () => {
        apiMock.apiExportCreate.mockResolvedValue({id: 5, type: 'LDJSON', running: true})
        apiMock.apiExportLogRetrieve.mockResolvedValue({id: 5, type: 'LDJSON', running: false, exportedRecipes: 2})

        const wrapper = mountDialog()
        await wrapper.setProps({modelValue: true})

        clickButton('Export')
        await flushPromises()

        expect(apiMock.apiExportCreate).toHaveBeenCalledWith(
            expect.objectContaining({exportRequest: expect.objectContaining({type: 'LDJSON', recipes: [RECIPE_1, RECIPE_2], all: false})})
        )
        // no format selector rendered — this is JSON-LD-only by design
        expect(document.body.textContent).not.toContain('Cheftap')

        expect(document.querySelector('[data-test="batch-export-download"]')).toBeTruthy()
    })
})

const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})

// the dialog rendered in place, so each test looks only at its own buttons
function mountOpen() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(BatchExportDialog, {props: {items: [RECIPE_1, RECIPE_2] as any, modelValue: true}, global: {plugins: [i18n], stubs: {VDialog: OpenDialog}}})
    const exportButton = () => wrapper.findAll('button').find(b => b.text() === 'Export')
    const download = () => wrapper.find('[data-test="batch-export-download"]')
    return {wrapper, exportButton, download}
}

describe('BatchExportDialog, waiting for the export', () => {
    beforeEach(() => {
        resetApiMock()
        addErrorMock.mockClear()
        apiMock.apiExportCreate.mockResolvedValue({id: 5, type: 'LDJSON', running: true})
    })
    afterEach(() => { vi.useRealTimers() })

    it('asks again every second while the export runs, then offers the download and stops asking', async () => {
        vi.useFakeTimers()
        apiMock.apiExportLogRetrieve
            .mockResolvedValueOnce({id: 5, running: true})
            .mockResolvedValueOnce({id: 5, running: true})
            .mockResolvedValue({id: 5, running: false, exportedRecipes: 2})
        const {exportButton, download} = mountOpen()

        await exportButton()!.trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        expect(apiMock.apiExportLogRetrieve.mock.calls).toEqual([[{id: 5}]])
        expect(exportButton()!.classes()).toContain('v-btn--loading')
        expect(download().exists()).toBe(false)

        await vi.advanceTimersByTimeAsync(999)
        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(1)
        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(2)
        expect(download().exists()).toBe(false)

        await vi.advanceTimersByTimeAsync(1000)
        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(3)
        expect(download().attributes('href')).toContain('export-file/5')
        expect(exportButton()).toBeUndefined()

        await vi.advanceTimersByTimeAsync(5000)
        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(3)
    })

    it('reports a failed ask for the state of the export, stops asking and can be tried again', async () => {
        vi.useFakeTimers()
        const failure = new Error('gone')
        apiMock.apiExportLogRetrieve.mockRejectedValue(failure)
        const {exportButton, download} = mountOpen()

        await exportButton()!.trigger('click')
        await vi.advanceTimersByTimeAsync(5000)

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(1)
        expect(exportButton()!.classes()).not.toContain('v-btn--loading')
        expect(download().exists()).toBe(false)
    })

    it('stops asking once the dialog is closed', async () => {
        vi.useFakeTimers()
        apiMock.apiExportLogRetrieve.mockResolvedValue({id: 5, running: true})
        const {wrapper, exportButton} = mountOpen()
        await exportButton()!.trigger('click')
        await vi.advanceTimersByTimeAsync(0)

        await wrapper.setProps({modelValue: false})
        await vi.advanceTimersByTimeAsync(5000)

        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(1)
    })

    it('stops asking when the page it is on is left', async () => {
        vi.useFakeTimers()
        apiMock.apiExportLogRetrieve.mockResolvedValue({id: 5, running: true})
        const {wrapper, exportButton} = mountOpen()
        await exportButton()!.trigger('click')
        await vi.advanceTimersByTimeAsync(0)

        wrapper.unmount()
        await vi.advanceTimersByTimeAsync(5000)

        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(1)
    })

    it('starts over when it is opened again while an answer for the closed export is still on its way', async () => {
        vi.useFakeTimers()
        let answer: (log: unknown) => void = () => {}
        apiMock.apiExportLogRetrieve.mockReturnValue(new Promise(resolve => { answer = resolve }))
        const {wrapper, exportButton, download} = mountOpen()
        await exportButton()!.trigger('click')
        await vi.advanceTimersByTimeAsync(0)

        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({modelValue: true})
        answer({id: 5, running: false, exportedRecipes: 2})
        await vi.advanceTimersByTimeAsync(0)

        expect(download().exists()).toBe(false)
        expect(exportButton()!.classes()).not.toContain('v-btn--loading')
    })

    it('leaves the new export alone when the ask for the closed one fails late', async () => {
        vi.useFakeTimers()
        let fail: (err: unknown) => void = () => {}
        apiMock.apiExportLogRetrieve
            .mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject }))
            .mockReturnValue(new Promise(() => {}))
        const {wrapper, exportButton} = mountOpen()
        await exportButton()!.trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({modelValue: true})
        apiMock.apiExportCreate.mockResolvedValue({id: 6, type: 'LDJSON', running: true})
        await exportButton()!.trigger('click')
        await vi.advanceTimersByTimeAsync(0)

        fail(new Error('gone'))
        await vi.advanceTimersByTimeAsync(0)

        expect(addErrorMock).not.toHaveBeenCalled()
        expect(exportButton()!.classes()).toContain('v-btn--loading')
    })

    it('ignores an export that is only created after the dialog was closed and opened again', async () => {
        let created: (log: unknown) => void = () => {}
        apiMock.apiExportCreate.mockReturnValue(new Promise(resolve => { created = resolve }))
        apiMock.apiExportLogRetrieve.mockResolvedValue({id: 5, running: false, exportedRecipes: 2})
        const {wrapper, exportButton, download} = mountOpen()
        await exportButton()!.trigger('click')

        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({modelValue: true})
        created({id: 5, type: 'LDJSON', running: true})
        await flushPromises()

        expect(apiMock.apiExportLogRetrieve).not.toHaveBeenCalled()
        expect(download().exists()).toBe(false)
        expect(exportButton()!.classes()).not.toContain('v-btn--loading')
    })

    it('leaves the new export alone when starting the closed one fails late', async () => {
        let fail: (err: unknown) => void = () => {}
        apiMock.apiExportCreate
            .mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject }))
            .mockReturnValue(new Promise(() => {}))
        const {wrapper, exportButton} = mountOpen()
        await exportButton()!.trigger('click')
        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({modelValue: true})
        await exportButton()!.trigger('click')

        fail(new Error('nope'))
        await flushPromises()

        expect(addErrorMock).not.toHaveBeenCalled()
        expect(exportButton()!.classes()).toContain('v-btn--loading')
    })

    it('reports an export that could not be started, and can be tried again', async () => {
        const failure = new Error('nope')
        apiMock.apiExportCreate.mockRejectedValue(failure)
        const {exportButton, download} = mountOpen()

        await exportButton()!.trigger('click')
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.CREATE_ERROR, failure]])
        expect(exportButton()!.classes()).not.toContain('v-btn--loading')
        expect(download().exists()).toBe(false)
        expect(apiMock.apiExportLogRetrieve).not.toHaveBeenCalled()
    })
})
