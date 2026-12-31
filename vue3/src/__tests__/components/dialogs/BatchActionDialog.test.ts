/**
 * BatchActionDialog is the container of a dialog that applies one action to a batch of selected items (batch edit, add to meal plan):
 * it owns the shell, the Cancel and submit buttons and what happens around the action. The dialog supplies its fields and the action.
 * On success it says so, closes and reports the change; on failure it says why, stays open so the user can retry, and reports nothing.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'

const addError = vi.hoisted(() => vi.fn())
const addPreparedMessage = vi.hoisted(() => vi.fn())
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError, addPreparedMessage})}))

import BatchActionDialog from '@/components/dialogs/BatchActionDialog.vue'
import {ErrorMessageType, PreparedMessage} from '@/stores/MessageStore'

// the real VDialog teleports its content; this one renders it in place
const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})

function mountDialog(props: Record<string, unknown> = {}, slots: Record<string, unknown> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Cancel: 'Cancel', Update: 'Update', Add: 'Add'}}, missingWarn: false, fallbackWarn: false})
    return mount(BatchActionDialog, {
        props: {modelValue: true, title: 'Batch edit', submit: vi.fn().mockResolvedValue(undefined), ...props},
        slots: {default: () => h('p', {class: 'fields'}, 'the fields'), ...slots},
        global: {plugins: [i18n], stubs: {VDialog: OpenDialog}},
    })
}

const button = (wrapper: ReturnType<typeof mountDialog>, text: string) => wrapper.findAll('button').find(b => b.text() === text)!

describe('BatchActionDialog', () => {
    beforeEach(() => { addError.mockClear(); addPreparedMessage.mockClear() })

    it('shows its title, sub title and the fields it is given', () => {
        const wrapper = mountDialog({subTitle: 'Updating 3 foods'})

        expect(wrapper.text()).toContain('Batch edit')
        expect(wrapper.text()).toContain('Updating 3 foods')
        expect(wrapper.get('.fields').text()).toBe('the fields')
    })

    it('runs the action when the submit button is pressed', async () => {
        const submit = vi.fn().mockResolvedValue(undefined)
        const wrapper = mountDialog({submit})

        await button(wrapper, 'Update').trigger('click')

        expect(submit).toHaveBeenCalledTimes(1)
    })

    it('on success says so, closes the dialog and reports the change', async () => {
        const wrapper = mountDialog()

        await button(wrapper, 'Update').trigger('click')
        await flushPromises()

        expect(addPreparedMessage).toHaveBeenCalledWith(PreparedMessage.UPDATE_SUCCESS)
        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
        expect(wrapper.emitted('change')).toHaveLength(1)
        expect(addError).not.toHaveBeenCalled()
    })

    it('on failure says why, stays open so it can be retried and reports no change', async () => {
        const failure = new Error('nope')
        const wrapper = mountDialog({submit: vi.fn().mockRejectedValue(failure)})

        await button(wrapper, 'Update').trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, failure)
        expect(wrapper.emitted('update:modelValue')).toBeUndefined()
        expect(wrapper.emitted('change')).toBeUndefined()
        expect(addPreparedMessage).not.toHaveBeenCalled()
        expect(button(wrapper, 'Update').attributes('disabled')).toBeUndefined()
    })

    it('uses the success message and the error type of the action it is told about', async () => {
        const failure = new Error('nope')
        const ok = mountDialog({successMessage: PreparedMessage.CREATE_SUCCESS, submit: vi.fn().mockResolvedValue(undefined)})
        const failing = mountDialog({errorType: ErrorMessageType.CREATE_ERROR, submit: vi.fn().mockRejectedValue(failure)})

        await button(ok, 'Update').trigger('click')
        await button(failing, 'Update').trigger('click')
        await flushPromises()

        expect(addPreparedMessage).toHaveBeenCalledWith(PreparedMessage.CREATE_SUCCESS)
        expect(addError).toHaveBeenCalledWith(ErrorMessageType.CREATE_ERROR, failure)
    })

    it('shows the submit button as busy and disables Cancel while the action runs, and not before or after', async () => {
        let finish: () => void = () => {}
        const wrapper = mountDialog({submit: () => new Promise<void>(resolve => { finish = resolve })})
        expect(button(wrapper, 'Update').classes()).not.toContain('v-btn--loading')

        await button(wrapper, 'Update').trigger('click')
        expect(button(wrapper, 'Update').classes()).toContain('v-btn--loading')
        expect(button(wrapper, 'Cancel').attributes('disabled')).toBeDefined()

        finish()
        await flushPromises()
        expect(button(wrapper, 'Cancel').attributes('disabled')).toBeUndefined()
    })

    it('cannot be submitted while told it is not ready', async () => {
        const submit = vi.fn().mockResolvedValue(undefined)
        const wrapper = mountDialog({submit, submitDisabled: true})

        await button(wrapper, 'Update').trigger('click')

        expect(button(wrapper, 'Update').attributes('disabled')).toBeDefined()
        expect(submit).not.toHaveBeenCalled()
    })

    it('labels the submit button as told, and closes from Cancel without running the action', async () => {
        const submit = vi.fn().mockResolvedValue(undefined)
        const wrapper = mountDialog({submit, submitLabel: 'Add'})

        expect(button(wrapper, 'Update')).toBeUndefined()
        expect(button(wrapper, 'Add')).toBeDefined()
        await button(wrapper, 'Cancel').trigger('click')

        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
        expect(submit).not.toHaveBeenCalled()
    })

    it('hands the options it does not know to the dialog, so each keeps its own size and activator', () => {
        const wrapper = mountDialog({}, {})
        const withAttrs = mount(BatchActionDialog, {
            props: {modelValue: true, title: 't', submit: vi.fn()},
            attrs: {'max-width': '1200px', activator: 'parent'},
            global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})], stubs: {VDialog: defineComponent({inheritAttrs: false, setup(_, {attrs, slots}) { return () => h('div', {class: 'dialog-stub', ...attrs}, slots.default?.()) }})}},
        })

        expect(wrapper.exists()).toBe(true)
        expect(withAttrs.get('.dialog-stub').attributes('max-width')).toBe('1200px')
        expect(withAttrs.get('.dialog-stub').attributes('activator')).toBe('parent')
    })
})
