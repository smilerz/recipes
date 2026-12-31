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
