/**
 * ModelEditDialog: the dialog around a model's editor. What the smoke test (components/smoke.test.ts, 'ModelEditDialog, opened') covers
 * is not repeated: the three events closing it, staying open after a create, and holding open while the editor has changes.
 */
import {describe, expect, it, vi} from 'vitest'
import {defineComponent} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'

vi.mock('@/components/model_editors/KeywordEditor.vue', () => ({
    __isTeleport: false, __isKeepAlive: false, __isSuspense: false, __esModule: true, [Symbol.toStringTag]: 'Module',
    default: {name: 'KeywordEditor', props: {item: null, itemId: null, itemDefaults: null, dialog: Boolean}, emits: ['save', 'create', 'delete', 'changedState', 'close'], template: '<div/>'},
}))
vi.mock('@/components/model_editors/UnitEditor.vue', () => ({
    __isTeleport: false, __isKeepAlive: false, __isSuspense: false, __esModule: true, [Symbol.toStringTag]: 'Module',
    default: {name: 'UnitEditor', props: ['item', 'itemId'], template: '<div/>'},
}))

vi.mock('@/components/model_editors/UnitConversionEditor.vue', () => ({
    __isTeleport: false, __isKeepAlive: false, __isSuspense: false, __esModule: true, [Symbol.toStringTag]: 'Module',
    default: {name: 'UnitConversionEditor', props: ['item', 'itemId', 'disabledFields'], template: '<div/>'},
}))

import ModelEditDialog from '@/components/dialogs/ModelEditDialog.vue'

const VDialogStub = defineComponent({name: 'VDialog', props: ['modelValue', 'persistent', 'activator'], template: '<div><slot /></div>'})

async function mountDialog(props: Record<string, unknown> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(ModelEditDialog, {props: {model: 'Keyword', ...props} as any, global: {plugins: [i18n], stubs: {VDialog: VDialogStub}}})
    await vi.dynamicImportSettled()
    await flushPromises()
    const dialog = () => wrapper.findComponent(VDialogStub)
    const editor = () => wrapper.findComponent({name: 'KeywordEditor'})
    return {wrapper, dialog, editor}
}

describe('ModelEditDialog', () => {
    it('hands the editor the item, its id and its defaults, and says it is in a dialog', async () => {
        const item = {id: 4, name: 'Vegan'}
        const itemDefaults = {name: 'New'}
        const {editor} = await mountDialog({modelValue: true, item, itemId: 4, itemDefaults})

        expect(editor().props()).toEqual({item, itemId: 4, itemDefaults, dialog: true})
    })

    it.each([['save', 'closeAfterSave'], ['delete', 'closeAfterDelete']])('stays open after a %s when told to, and still passes it on', async (event, prop) => {
        const {wrapper, editor, dialog} = await mountDialog({modelValue: true, [prop]: false})

        editor().vm.$emit(event, {id: 8})
        await flushPromises()

        expect(wrapper.emitted(event)).toEqual([[{id: 8}]])
        expect(dialog().props('modelValue')).toBe(true)
        expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    })

    it('closes when the editor asks to', async () => {
        const {wrapper, editor, dialog} = await mountDialog({modelValue: true})

        editor().vm.$emit('close')
        await flushPromises()

        expect(dialog().props('modelValue')).toBe(false)
        expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
    })

    it('can be told to stay open against a click outside, changes or none', async () => {
        const {dialog, editor} = await mountDialog({modelValue: true, persistent: true})
        expect(dialog().props('persistent')).toBe(true)

        editor().vm.$emit('changedState', false)
        await flushPromises()

        expect(dialog().props('persistent')).toBe(true)
    })

    it('has no activator when its parent opens it through the model', async () => {
        const {dialog} = await mountDialog({modelValue: false})

        expect(dialog().props('activator')).toBeUndefined()
    })

    it('opens from the activator it is given when there is no model', async () => {
        const {dialog} = await mountDialog({activator: '#open-me'})

        expect(dialog().props('activator')).toBe('#open-me')
    })

    it('forgets the editor\'s unsaved changes once it has closed', async () => {
        const {dialog, editor} = await mountDialog()
        dialog().vm.$emit('update:modelValue', true)
        editor().vm.$emit('changedState', true)
        await flushPromises()
        expect(dialog().props('persistent')).toBe(true)

        editor().vm.$emit('close')
        await flushPromises()

        expect(dialog().props('persistent')).toBe(false)
    })

    it('tells the editor which fields are not to be changed', async () => {
        const {wrapper} = await mountDialog({model: 'UnitConversion', modelValue: true, disabledFields: ['food']})

        expect(wrapper.findComponent({name: 'UnitConversionEditor'}).props('disabledFields')).toEqual(['food'])
    })

    it('swaps the editor when its model changes', async () => {
        const {wrapper, editor} = await mountDialog({modelValue: true})
        expect(editor().exists()).toBe(true)

        await wrapper.setProps({model: 'Unit'})
        await vi.dynamicImportSettled()
        await flushPromises()

        expect(wrapper.findComponent({name: 'UnitEditor'}).exists()).toBe(true)
        expect(editor().exists()).toBe(false)
    })
})
