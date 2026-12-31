/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first).
 * FdcSearchDialog: search the FoodData Central database and pick one of its foods.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {VTextField} from 'vuetify/components'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
const addError = vi.hoisted(() => vi.fn())
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError})}))

import FdcSearchDialog from '@/components/dialogs/FdcSearchDialog.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})
const RESULTS = {foods: [{fdcId: 111, description: 'Tomato, raw', dataType: 'Foundation'}, {fdcId: 222, description: 'Tomato soup', dataType: 'SR Legacy'}]}

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(FdcSearchDialog, {props: {modelValue: true}, global: {plugins: [i18n], stubs: {VDialog: OpenDialog}}})
}

async function search(wrapper: ReturnType<typeof mountDialog>, query: string) {
    await wrapper.find('input').setValue(query)
    await wrapper.find('.v-input__append button').trigger('click')
    await flushPromises()
}

describe('FdcSearchDialog', () => {
    beforeEach(() => { resetApiMock(); addError.mockClear(); apiMock.apiFdcSearchRetrieve = vi.fn() })

    it('searches the typed query in the data types selected by default, excluding branded foods', async () => {
        apiMock.apiFdcSearchRetrieve.mockResolvedValue(RESULTS)
        const wrapper = mountDialog()

        await search(wrapper, 'tomato')

        expect(apiMock.apiFdcSearchRetrieve).toHaveBeenCalledWith({query: 'tomato', dataType: ['Foundation', 'Survey (FNDDS)', 'SR Legacy']})
    })

    it('searches when Enter is pressed in the field', async () => {
        apiMock.apiFdcSearchRetrieve.mockResolvedValue(RESULTS)
        const wrapper = mountDialog()

        await wrapper.find('input').setValue('tomato')
        await wrapper.find('input').trigger('keydown', {key: 'Enter'})
        await flushPromises()

        expect(apiMock.apiFdcSearchRetrieve).toHaveBeenCalledTimes(1)
    })

    it('lists each result with its data type and id', async () => {
        apiMock.apiFdcSearchRetrieve.mockResolvedValue(RESULTS)
        const wrapper = mountDialog()

        await search(wrapper, 'tomato')

        const rows = wrapper.findAll('.v-list-item')
        expect(rows).toHaveLength(2)
        expect(rows[0].text()).toContain('Tomato, raw')
        expect(rows[0].text()).toContain('Foundation')
        expect(rows[0].text()).toContain('111')
    })

    it('emits the chosen food id and closes', async () => {
        apiMock.apiFdcSearchRetrieve.mockResolvedValue(RESULTS)
        const wrapper = mountDialog()
        await search(wrapper, 'tomato')

        await wrapper.findAll('.v-list-item')[1].trigger('click')

        expect(wrapper.emitted('selected')).toEqual([[222]])
        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
    })

    // a search box holds nothing to lose
    it('closes from the header close button without asking, also after something was typed', async () => {
        const wrapper = mountDialog()
        await wrapper.find('input').setValue('tomato')

        await wrapper.find('.v-card button').trigger('click')
        await flushPromises()

        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
    })

    it('sends an empty query as it is', async () => {
        apiMock.apiFdcSearchRetrieve.mockResolvedValue({foods: []})
        const wrapper = mountDialog()

        await wrapper.find('.v-input__append button').trigger('click')
        await flushPromises()

        expect(apiMock.apiFdcSearchRetrieve.mock.calls.map((c: any[]) => c[0].query)).toEqual([''])
    })

    it('reports a failed search and lists nothing', async () => {
        const failure = new Error('nope')
        apiMock.apiFdcSearchRetrieve.mockRejectedValue(failure)
        const wrapper = mountDialog()

        await search(wrapper, 'tomato')

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, failure)
        expect(wrapper.findAll('.v-list-item')).toHaveLength(0)
    })

    it('replaces the earlier results with nothing when a search finds nothing, without an error or a spinner left over', async () => {
        apiMock.apiFdcSearchRetrieve.mockResolvedValueOnce(RESULTS).mockResolvedValueOnce({foods: []})
        const wrapper = mountDialog()
        await search(wrapper, 'tomato')
        expect(wrapper.findAll('.v-list-item')).toHaveLength(2)

        await search(wrapper, 'zzz')

        expect(wrapper.findAll('.v-list-item')).toHaveLength(0)
        expect(addError).not.toHaveBeenCalled()
        expect(wrapper.findComponent(VTextField).props('loading')).toBe(false)
    })
})
