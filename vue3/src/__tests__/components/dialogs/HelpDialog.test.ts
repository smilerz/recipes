/**
 * HelpDialog is the one dialog that shows the help pages (HelpView): from the app menu it opens from its parent, from the Language
 * select and the hierarchy editor it is opened by their own state and starts on the section that fits them. It has a button that
 * shows or hides the help menu.
 */
import {describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createPinia} from 'pinia'
import {VWindow} from 'vuetify/components'
import {createTestRouter} from '@/__tests__/testRouter'
// HelpDialog → HelpView → @/i18n.ts → virtual:locale-coverage, a Vite plugin that is not loaded in the vitest env
vi.mock('@/i18n', () => ({SUPPORT_LOCALES: [{code: 'en', label: 'English'}], resolveLocale: (c: string) => c, localeCoverage: {en: 100}, LOCALE_MIN_COVERAGE: 0}))

import HelpDialog from '@/components/dialogs/HelpDialog.vue'

// the real VDialog teleports its content; this one renders it in place and shows the options it was given
const DialogStub = defineComponent({inheritAttrs: false, setup(_, {attrs, slots}) { return () => h('div', {class: 'dialog-stub', 'data-activator': String(attrs.activator)}, slots.default?.()) }})
const HelpViewStub = defineComponent({
    props: ['modelValue', 'defaultSection'],
    setup(props) { return () => h('div', {class: 'help-view', 'data-open': String(props.modelValue), 'data-section': String(props.defaultSection)}) },
})

function mountDialog(props: Record<string, unknown> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Help: 'Help'}}, missingWarn: false, fallbackWarn: false})
    return mount(HelpDialog, {props, global: {plugins: [i18n], stubs: {VDialog: DialogStub, HelpView: HelpViewStub}}})
}

describe('HelpDialog', () => {
    it('shows the help pages under the title Help', () => {
        const w = mountDialog({modelValue: true})

        expect(w.text()).toContain('Help')
        expect(w.get('.v-card-title .d-flex > .v-btn + span').text()).toBe('Help')
        expect(w.find('.help-view').exists()).toBe(true)
    })

    it('opens from its parent when nothing else controls it, and from its own state when given one', () => {
        expect(mountDialog().get('.dialog-stub').attributes('data-activator')).toBe('parent')
        expect(mountDialog({modelValue: false}).get('.dialog-stub').attributes('data-activator')).toBe('undefined')
    })

    it('starts on the section it is given', () => {
        const w = mountDialog({modelValue: true, defaultSection: 'hierarchy'})

        expect(w.get('.help-view').attributes('data-section')).toBe('hierarchy')
        expect(mountDialog({modelValue: true, defaultSection: 'books'}).get('.help-view').attributes('data-section')).toBe('books')
        expect(mountDialog({modelValue: true}).get('.help-view').attributes('data-section')).toBe('undefined')
    })

    it('shows the help page of that section, and the start page when given none', async () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const router = createTestRouter()
        const shown = async (props: Record<string, unknown>) => {
            const w = mount(HelpDialog, {props: {modelValue: true, ...props}, global: {plugins: [createPinia(), i18n, router], stubs: {VDialog: DialogStub, VNavigationDrawer: true, VLayout: {template: '<div><slot/></div>'}, VMain: {template: '<div><slot/></div>'}}}})
            await flushPromises()
            return w.findComponent(VWindow).props('modelValue')
        }

        expect(await shown({defaultSection: 'hierarchy'})).toBe('hierarchy')
        expect(await shown({})).toBe('start')
    })

    it('uses the title it is given', () => {
        const w = mountDialog({modelValue: true, title: 'Help: Hierarchy'})

        expect(w.text()).toContain('Help: Hierarchy')
        // the given title instead of the usual one, in the title's place
        expect(w.get('.v-card-title .d-flex > .v-btn + span').text()).toBe('Help: Hierarchy')
    })

    it('shows and hides the help menu with the button in its header', async () => {
        const w = mountDialog({modelValue: true})
        const before = w.get('.help-view').attributes('data-open')

        await w.get('.v-card-title .v-btn[class*="v-btn--icon"]').trigger('click')

        expect(w.get('.help-view').attributes('data-open')).not.toBe(before)
    })

    it('closes from the close button of the header and says so', async () => {
        const w = mountDialog({modelValue: true})
        const buttons = w.findAll('.v-card-title button')

        await buttons[buttons.length - 1].trigger('click')

        expect(w.emitted('update:modelValue')?.at(-1)).toEqual([false])
    })
})
