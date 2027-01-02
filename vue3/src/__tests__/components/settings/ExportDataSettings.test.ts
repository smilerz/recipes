import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

const addError = vi.hoisted(() => vi.fn())
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addPreparedMessage: vi.fn()}),
}))

import ExportDataSettings from '@/components/settings/ExportDataSettings.vue'

function mountSettings() {
    const pinia = createPinia()
    const i18n = createI18n({
        legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false,
        messages: { en: { PortableDataExportSummary: '{foods} foods, {keywords} keywords, {books} books exported.' } },
    })
    return mount(ExportDataSettings, {
        global: { plugins: [pinia, i18n] },
    })
}

describe('ExportDataSettings', () => {
    beforeEach(() => {
        resetApiMock()
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
        // jsdom doesn't implement URL.createObjectURL/revokeObjectURL
        global.URL.createObjectURL = vi.fn(() => 'blob:mock-url')
        global.URL.revokeObjectURL = vi.fn()
    })

    it('defaults to the Recipes scope and shows the existing recipe export form', () => {
        const wrapper = mountSettings()
        expect(wrapper.find('[data-test="portable-export-foods"]').exists()).toBe(false)
        const labels = wrapper.findAll('.v-form .v-label').map(l => l.text())
        expect(labels).toEqual(expect.arrayContaining(['Type', 'AllRecipes', 'Recipe', 'SavedSearch']))
    })

    it('switching to the Food/Keywords/Books scope shows scope checkboxes, all checked by default', async () => {
        const wrapper = mountSettings()
        await wrapper.find('[data-test="export-scope-portable"]').trigger('click')
        await flushPromises()

        expect(wrapper.find('[data-test="portable-export-foods"]').exists()).toBe(true)
        expect(wrapper.find('[data-test="portable-export-keywords"]').exists()).toBe(true)
        expect(wrapper.find('[data-test="portable-export-books"]').exists()).toBe(true)
    })

    it('exporting portable data calls the API with the selected scope and triggers a download', async () => {
        // raw envelope passthrough (no typed model) - keys stay snake_case, as Django sends them
        apiMock.apiExportPortableDataCreate.mockResolvedValue({
            tandoor_export_format: 'portable-data-v1',
            exported_at: '2026-08-13T00:00:00Z',
            content: { foods: [{ name: 'Carrot' }], keywords: [], books: [], warnings: [] },
        })

        const wrapper = mountSettings()
        await wrapper.find('[data-test="export-scope-portable"]').trigger('click')
        await flushPromises()

        await wrapper.find('[data-test="portable-export-btn"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiExportPortableDataCreate).toHaveBeenCalledWith({
            portableDataExportRequest: { includeFoods: true, includeKeywords: true, includeBooks: true },
        })
        expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled()
        expect(wrapper.find('[data-test="portable-export-summary"]').text()).toContain('1')
    })

    it('unchecking a scope checkbox excludes it from the export request', async () => {
        apiMock.apiExportPortableDataCreate.mockResolvedValue({
            tandoor_export_format: 'portable-data-v1', exported_at: '2026-08-13T00:00:00Z',
            content: { foods: [], keywords: [], books: [], warnings: [] },
        })

        const wrapper = mountSettings()
        await wrapper.find('[data-test="export-scope-portable"]').trigger('click')
        await flushPromises()
        await wrapper.find('[data-test="portable-export-books"] input').setValue(false)

        await wrapper.find('[data-test="portable-export-btn"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiExportPortableDataCreate).toHaveBeenCalledWith({
            portableDataExportRequest: { includeFoods: true, includeKeywords: true, includeBooks: false },
        })
    })
})

describe('ExportDataSettings recipe export and failures', () => {
    let wrapper: any
    beforeEach(() => { resetApiMock(); addError.mockReset() })
    afterEach(() => {
        wrapper?.unmount()
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    function mountForExport() {
        const pinia = createPinia()
        const i18n = createI18n({legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: {en: {}}})
        wrapper = mount(ExportDataSettings, {global: {plugins: [pinia, i18n]}})
        return wrapper
    }

    const exportButton = () => wrapper.findAll('button').find((b: any) => b.text() === 'Export')!
    const allRecipes = () => wrapper.findAll('.v-checkbox').find((c: any) => c.text() === 'AllRecipes')!.get('input')

    it('exports all recipes, polls until it is done, then offers the download', async () => {
        vi.useFakeTimers()
        apiMock.apiExportCreate.mockResolvedValue({id: 12, running: true, exportedRecipes: 0})
        apiMock.apiExportLogRetrieve
            .mockResolvedValueOnce({id: 12, running: true, exportedRecipes: 1})
            .mockResolvedValue({id: 12, running: false, exportedRecipes: 2})
        mountForExport()
        expect(exportButton().attributes('disabled')).toBeDefined()

        await allRecipes().setValue(true)
        await exportButton().trigger('click')
        await flushPromises()

        expect(apiMock.apiExportCreate.mock.calls).toEqual([[{exportRequest: {all: true, type: 'DEFAULT', recipes: [], customFilter: null}}]])
        expect(wrapper.text()).toContain('Recipes: 1')
        expect(exportButton().classes()).toContain('v-btn--loading')

        await vi.advanceTimersByTimeAsync(1000)

        expect(apiMock.apiExportLogRetrieve.mock.calls).toEqual([[{id: 12}], [{id: 12}]])
        expect(wrapper.text()).toContain('Recipes: 2')
        expect(exportButton().classes()).not.toContain('v-btn--loading')
        expect(wrapper.find('a[href*="export-file/12"]').text()).toBe('Download')
    })

    /** an export of all recipes that has been started, with fake timers */
    async function startExport() {
        vi.useFakeTimers()
        apiMock.apiExportCreate.mockResolvedValue({id: 12, running: true, exportedRecipes: 0})
        mountForExport()
        await allRecipes().setValue(true)
        await exportButton().trigger('click')
        await flushPromises()
    }

    it('stops asking when the page is left', async () => {
        apiMock.apiExportLogRetrieve.mockResolvedValue({id: 12, running: true})
        await startExport()

        wrapper.unmount()
        wrapper = undefined
        await vi.advanceTimersByTimeAsync(60000)

        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(1)
    })

    it('asks again after a read that failed once', async () => {
        apiMock.apiExportLogRetrieve
            .mockRejectedValueOnce(new Error('blip'))
            .mockResolvedValue({id: 12, running: false, exportedRecipes: 2})
        await startExport()

        await vi.advanceTimersByTimeAsync(5000)

        expect(wrapper.find('a[href*="export-file/12"]').text()).toBe('Download')
        expect(exportButton().classes()).not.toContain('v-btn--loading')
        expect(addError).not.toHaveBeenCalled()
    })

    it('says so when the export cannot be read time after time, and can be tried again', async () => {
        const failure = new Error('gone')
        apiMock.apiExportLogRetrieve.mockRejectedValue(failure)
        await startExport()

        await vi.advanceTimersByTimeAsync(60000)

        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
        expect(exportButton().classes()).not.toContain('v-btn--loading')
    })

    it('asks less often the longer the export runs, at the least every ten seconds', async () => {
        apiMock.apiExportLogRetrieve.mockResolvedValue({id: 12, running: true})
        await startExport()
        await vi.advanceTimersByTimeAsync(1000)
        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(2)

        await vi.advanceTimersByTimeAsync(1000)
        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(2)
        await vi.advanceTimersByTimeAsync(500)
        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(3)

        await vi.advanceTimersByTimeAsync(60000)
        apiMock.apiExportLogRetrieve.mockClear()
        await vi.advanceTimersByTimeAsync(30000)
        expect(apiMock.apiExportLogRetrieve).toHaveBeenCalledTimes(3)
    })

    it('says so when the recipe export cannot be started, and can be tried again', async () => {
        const failure = new Error('no')
        apiMock.apiExportCreate.mockRejectedValue(failure)
        mountForExport()

        await allRecipes().setValue(true)
        await exportButton().trigger('click')
        await flushPromises()

        expect(addError.mock.calls).toEqual([['CREATE_ERROR', failure]])
        expect(exportButton().classes()).not.toContain('v-btn--loading')
        expect(apiMock.apiExportLogRetrieve).not.toHaveBeenCalled()
    })

    it('says so when the portable export is refused, without a summary or a download', async () => {
        const failure = new Error('no')
        apiMock.apiExportPortableDataCreate.mockRejectedValue(failure)
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
        mountForExport()

        await wrapper.get('[data-test="export-scope-portable"]').trigger('click')
        await wrapper.get('[data-test="portable-export-btn"]').trigger('click')
        await flushPromises()

        expect(addError.mock.calls).toEqual([['CREATE_ERROR', failure]])
        expect(wrapper.find('[data-test="portable-export-summary"]').exists()).toBe(false)
        expect(wrapper.get('[data-test="portable-export-btn"]').classes()).not.toContain('v-btn--loading')
        expect(click).not.toHaveBeenCalled()
    })
})
