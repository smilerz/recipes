import {afterEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createVuetify} from 'vuetify'
import BtnCopy from '@/components/buttons/BtnCopy.vue'

describe('BtnCopy', () => {
    afterEach(() => {
        delete (document as any).execCommand
        document.body.innerHTML = ''
    })

    it('copies on a page without a clipboard API, as over plain http', async () => {
        expect('clipboard' in navigator).toBe(false)
        let copied = ''
        document.execCommand = vi.fn(() => { copied = document.querySelector<HTMLTextAreaElement>('textarea[readonly]')!.value; return true })
        const i18n = createI18n({legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: {en: {}}})
        const wrapper = mount(BtnCopy, {props: {copyValue: 'secret link'}, global: {plugins: [createVuetify(), i18n]}})

        await wrapper.get('button').trigger('click')
        await flushPromises()

        expect(copied).toBe('secret link')
        wrapper.unmount()
    })
})
