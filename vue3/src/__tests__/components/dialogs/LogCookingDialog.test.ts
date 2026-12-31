/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first).
 * LogCookingDialog: record that a recipe was cooked, with servings, an optional rating and an optional comment.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {VNumberInput, VRating} from 'vuetify/components'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
const {addError, addPreparedMessage} = vi.hoisted(() => ({addError: vi.fn(), addPreparedMessage: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError, addPreparedMessage})}))

import LogCookingDialog from '@/components/dialogs/LogCookingDialog.vue'
import {ErrorMessageType, PreparedMessage} from '@/stores/MessageStore'

// the real VDialog teleports its content; here it only has to render in place
const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(LogCookingDialog, {
        props: {recipe: {id: 7, name: 'Soup', servings: 4} as any, modelValue: true},
        global: {plugins: [i18n], stubs: {VDialog: OpenDialog}},
    })
}

const button = (wrapper: ReturnType<typeof mountDialog>, text: string) => wrapper.findAll('button').find(b => b.text() === text)!

describe('LogCookingDialog', () => {
    beforeEach(() => { resetApiMock(); addError.mockClear(); addPreparedMessage.mockClear() })

    it('is titled for logging a cook and starts with the recipe servings', () => {
        const wrapper = mountDialog()

        expect(wrapper.text()).toContain('Log_Cooking')
        expect((wrapper.find('input[inputmode="decimal"], input[type="text"]').element as HTMLInputElement).value).toBe('4.00')
    })

    // a Save is drawn with the disk, as in every editor: the + is for Create
    it('draws its Save with the save icon', () => {
        const save = mountDialog().findAllComponents({name: 'VBtn'}).find(b => b.text() === 'Save')!
        expect(save.props('prependIcon')).toBe('$save')
        // drawn before the label, and nothing after it
        expect(save.find('.v-btn__prepend .v-icon').exists()).toBe(true)
        expect(save.find('.v-btn__append').exists()).toBe(false)
    })

    it('sends the rating that was given, with the servings as stepped', async () => {
        apiMock.apiCookLogCreate.mockResolvedValue({})
        const wrapper = mountDialog()
        wrapper.findComponent(VNumberInput).vm.$emit('update:modelValue', 6)
        wrapper.findComponent(VRating).vm.$emit('update:modelValue', 3)

        await button(wrapper, 'Save').trigger('click')
        await flushPromises()

        expect(apiMock.apiCookLogCreate).toHaveBeenCalledWith({cookLog: {recipe: 7, servings: 6, rating: 3}})
    })

    it('saves the cook log for the recipe with its servings and no empty rating or comment', async () => {
        apiMock.apiCookLogCreate.mockResolvedValue({})
        const wrapper = mountDialog()

        await button(wrapper, 'Save').trigger('click')
        await flushPromises()

        expect(apiMock.apiCookLogCreate).toHaveBeenCalledWith({cookLog: {recipe: 7, servings: 4}})
    })

    it('sends the typed comment along', async () => {
        apiMock.apiCookLogCreate.mockResolvedValue({})
        const wrapper = mountDialog()
        await wrapper.find('textarea').setValue('Needed more salt')

        await button(wrapper, 'Save').trigger('click')
        await flushPromises()

        expect(apiMock.apiCookLogCreate).toHaveBeenCalledWith({cookLog: {recipe: 7, servings: 4, comment: 'Needed more salt'}})
    })

    it('confirms and closes once saved', async () => {
        apiMock.apiCookLogCreate.mockResolvedValue({})
        const wrapper = mountDialog()

        await button(wrapper, 'Save').trigger('click')
        await flushPromises()

        expect(addPreparedMessage).toHaveBeenCalledWith(PreparedMessage.CREATE_SUCCESS)
        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
    })

    it('reports the error and stays open when saving fails', async () => {
        const failure = new Error('nope')
        apiMock.apiCookLogCreate.mockRejectedValue(failure)
        const wrapper = mountDialog()

        await button(wrapper, 'Save').trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.CREATE_ERROR, failure)
        expect(wrapper.emitted('update:modelValue')).toBeUndefined()
        expect((button(wrapper, 'Save').element as HTMLButtonElement).disabled).toBe(false)
    })

    it('disables Save and the comment while the log is being saved, and Cancel closes without saving', async () => {
        apiMock.apiCookLogCreate.mockReturnValue(new Promise(() => {}))
        const wrapper = mountDialog()

        await button(wrapper, 'Save').trigger('click')

        expect((button(wrapper, 'Save').element as HTMLButtonElement).disabled).toBe(true)
        expect((wrapper.find('textarea').element as HTMLTextAreaElement).disabled).toBe(true)

        await button(wrapper, 'Cancel').trigger('click')
        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
        expect(apiMock.apiCookLogCreate).toHaveBeenCalledTimes(1)
    })
})
