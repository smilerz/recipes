/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first):
 * a HelpDialog without a v-model keeps its own open state (it opens from its parent, the app menu) and closes itself.
 */
import {describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
vi.mock('@/i18n', () => ({SUPPORT_LOCALES: [{code: 'en', label: 'English'}], resolveLocale: (c: string) => c, localeCoverage: {en: 100}, LOCALE_MIN_COVERAGE: 0}))

import HelpDialog from '@/components/dialogs/HelpDialog.vue'

// shows its content only while open, like the real dialog
const DialogStub = defineComponent({
    inheritAttrs: false,
    props: ['modelValue'],
    emits: ['update:modelValue'],
    setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) },
})
const HelpViewStub = defineComponent({setup() { return () => h('div', {class: 'help-view'}) }})

describe('HelpDialog without a v-model', () => {
    it('opens when its dialog asks to open and closes again from the close button, without telling any parent', async () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Help: 'Help'}}, missingWarn: false, fallbackWarn: false})
        const w = mount(HelpDialog, {global: {plugins: [i18n], stubs: {VDialog: DialogStub, HelpView: HelpViewStub}}})
        expect(w.find('.help-view').exists()).toBe(false)

        await w.getComponent(DialogStub).vm.$emit('update:modelValue', true)
        expect(w.find('.help-view').exists()).toBe(true)
        expect(w.text()).toContain('Help')

        const buttons = w.findAll('.v-card-title .v-btn')
        await buttons[buttons.length - 1].trigger('click')

        expect(w.find('.help-view').exists()).toBe(false)
        expect(w.emitted('update:modelValue')).toBeUndefined()
    })
})
