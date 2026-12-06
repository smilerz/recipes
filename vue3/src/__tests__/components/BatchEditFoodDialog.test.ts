/**
 * Regression coverage for BatchEditFoodDialog: a tall dialog, the pilot for header and footer that step aside while its content scrolls.
 * Its header must be the scroll-aware one and its footer the pinned one, and Cancel must still close it.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '../api-mock'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError: vi.fn(), addPreparedMessage: vi.fn()})}))

import BatchEditFoodDialog from '@/components/dialogs/BatchEditFoodDialog.vue'

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {BatchEdit: 'Batch edit', Cancel: 'Cancel', Update: 'Update', More: 'More'}}, missingWarn: false, fallbackWarn: false})
    return mount(BatchEditFoodDialog, {
        props: {items: [], modelValue: true},
        global: {plugins: [i18n], stubs: {VDialog: {template: '<div class="dialog-stub"><slot /></div>'}, ModelSelect: true}},
    })
}

describe('BatchEditFoodDialog', () => {
    it('has a header pinned to the top of the dialog that carries its title and close button', () => {
        const w = mountDialog()
        expect(w.get('.chrome-bar--top').text()).toContain('Batch edit')
        expect(w.find('.chrome-bar--top button').exists()).toBe(true)
    })

    it('has its Cancel and Update buttons in a footer pinned to the bottom of the dialog', () => {
        const w = mountDialog()
        const footer = w.get('.chrome-bar--bottom')
        expect(footer.text()).toContain('Cancel')
        expect(footer.text()).toContain('Update')
    })

    it('closes with Cancel', async () => {
        const w = mountDialog()
        const cancel = w.findAll('.chrome-bar--bottom button').find(b => b.text().includes('Cancel'))!
        await cancel.trigger('click')
        expect(w.emitted('update:modelValue')?.[0]).toEqual([false])
    })

    // regression coverage (written after the dialog moved onto BatchActionDialog)
    it('updates the selected foods when Update is pressed, then reports the change', async () => {
        resetApiMock()
        apiMock.apiFoodBatchUpdateUpdate.mockResolvedValue({})
        const w = mountDialog()
        await w.setProps({items: [{id: 3}, {id: 5}] as any, modelValue: false})
        await w.setProps({modelValue: true})

        await w.findAll('.chrome-bar--bottom button').find(b => b.text().includes('Update'))!.trigger('click')
        await flushPromises()

        expect(apiMock.apiFoodBatchUpdateUpdate).toHaveBeenCalledWith(expect.objectContaining({foodBatchUpdate: expect.objectContaining({foods: [3, 5]})}))
        expect(w.emitted('change')).toHaveLength(1)
    })
})
