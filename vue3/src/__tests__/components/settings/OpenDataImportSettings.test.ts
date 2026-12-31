import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return { useStorage: (_key: string, defaultValue: any) => ref(defaultValue) }
})

import OpenDataImportSettings from '@/components/settings/OpenDataImportSettings.vue'

function mountSettings() {
    const pinia = createPinia()
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
    return mount(OpenDataImportSettings, {
        global: { plugins: [pinia, i18n] },
    })
}

describe('OpenDataImportSettings', () => {
    beforeEach(() => {
        resetApiMock()
    })

    // feat-settings-open-data-import-tc02/tc03: a non-admin account 403s on
    // GET /api/import-open-data/. Previously this surfaced as a raw error toast
    // while the page kept rendering an empty Language select with no Save button.
    it('shows a graceful permission message instead of a broken empty form on a 403', async () => {
        apiMock.apiImportOpenDataRetrieve.mockRejectedValue({ response: { status: 403 } })

        const wrapper = mountSettings()
        await flushPromises()

        expect(wrapper.find('[data-test="open-data-permission-denied"]').exists()).toBe(true)
        expect(wrapper.find('button').exists()).toBe(false)
    })

    it('renders the normal import form when the request succeeds', async () => {
        apiMock.apiImportOpenDataRetrieve.mockResolvedValue({
            versions: ['en'],
            datatypes: ['food'],
            en: { food: 10 },
        })

        const wrapper = mountSettings()
        await flushPromises()

        expect(wrapper.find('[data-test="open-data-permission-denied"]').exists()).toBe(false)
        expect(wrapper.findComponent({name: 'VSelect'}).props('items')).toEqual(['en'])
    })
})

describe('OpenDataImportSettings import and failures', () => {
    let wrapper: any
    let addError: any

    beforeEach(() => resetApiMock())
    afterEach(() => {
        wrapper?.unmount()
        vi.restoreAllMocks()
    })

    const counts = {food: 11, unit: 12, category: 13, property: 14, store: 15, conversion: 16}
    const metadata = {versions: ['en', 'de'], datatypes: Object.keys(counts), en: counts}

    async function mountForImport() {
        const pinia = createPinia()
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        addError = vi.fn()
        pinia.use(({store}) => { if (store.$id === 'message_store') return {addError} })
        wrapper = mount(OpenDataImportSettings, {global: {plugins: [pinia, i18n]}})
        await flushPromises()
    }

    const language = () => wrapper.findComponent({name: 'VSelect'})
    const importButton = () => wrapper.findAll('button').find((b: any) => b.text() === 'Import')!

    async function pickEnglish() {
        language().vm.$emit('update:modelValue', 'en')
        await flushPromises()
    }

    it('offers the versions, and the counts of the one picked', async () => {
        apiMock.apiImportOpenDataRetrieve.mockResolvedValue(metadata)
        await mountForImport()
        expect(language().props('items')).toEqual(['en', 'de'])

        await pickEnglish()

        expect(wrapper.findAll('tbody tr').map((r: any) => r.findAll('td')[2].text())).toEqual(['11', '12', '13', '14', '15', '16'])
    })

    it('imports the ticked data types and shows what was done with each', async () => {
        apiMock.apiImportOpenDataRetrieve.mockResolvedValue(metadata)
        apiMock.apiImportOpenDataCreate.mockResolvedValue({unit: {totalCreated: 2, totalUpdated: 3, totalUntouched: 4, totalErrored: 5}})
        await mountForImport()
        await pickEnglish()
        await wrapper.findAll('tbody input[type="checkbox"]')[0].setValue(false)

        // updating existing entries is left off, so this does not decide whether it should ask first
        await wrapper.findAllComponents({name: 'VCheckbox'}).find((c: any) => String(c.props('label')).includes('Update'))!.find('input').setValue(false)

        await importButton().trigger('click')
        await flushPromises()

        expect(apiMock.apiImportOpenDataCreate.mock.calls).toEqual([[{importOpenData: {
            useMetric: true, updateExisting: false, selectedVersion: 'en', selectedDatatypes: ['unit', 'category', 'property', 'conversion'],
        }}]])
        const rows = wrapper.findAll('tbody tr')
        expect(rows[1].findAll('td')[3].findAll('p').map((p: any) => p.text())).toEqual(['2 Created', '3 Updated', '4 Unchanged', '5 Error'])
        expect(rows[0].findAll('td')[3].text()).toBe('')
    })

    it('reports a failed import once and stops loading', async () => {
        const failure = new Error('boom')
        apiMock.apiImportOpenDataRetrieve.mockResolvedValue(metadata)
        apiMock.apiImportOpenDataCreate.mockRejectedValue(failure)
        await mountForImport()
        await pickEnglish()

        await importButton().trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledTimes(1)
        expect(addError.mock.calls[0][1]).toBe(failure)
        expect(importButton().classes()).not.toContain('v-btn--loading')
    })

    it('reports a failure other than 403 as an error, not as missing permission', async () => {
        const failure = {response: {status: 500}}
        apiMock.apiImportOpenDataRetrieve.mockRejectedValue(failure)

        await mountForImport()

        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
        expect(wrapper.find('[data-test="open-data-permission-denied"]').exists()).toBe(false)
    })
})
