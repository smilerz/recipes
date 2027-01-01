/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first).
 * ImportTandoorDialog: a card on the recipe page opens a dialog that explains how to import the recipe into tandoor.dev or a self hosted
 * Tandoor; the two ways are tabs in the header of the dialog.
 */
import {describe, expect, it} from 'vitest'
import {defineComponent, h} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import ImportTandoorDialog from '@/components/dialogs/ImportTandoorDialog.vue'

// shows its content only while open, like the real dialog (which teleports it)
const DialogStub = defineComponent({
    inheritAttrs: false,
    props: ['modelValue'],
    setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) },
})

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {ImportIntoTandoor: 'Import into Tandoor', SelfHosted: 'Self hosted', CreateAccount: 'Create account', Import: 'Import', URL: 'Address', Url: 'Url'}}, missingWarn: false, fallbackWarn: false})
    return mount(ImportTandoorDialog, {global: {plugins: [i18n], stubs: {VDialog: DialogStub}}, props: {}})
}

async function open(w: ReturnType<typeof mountDialog>) {
    await w.get('.v-card').trigger('click')
    return w.get('.dialog-stub')
}

describe('ImportTandoorDialog', () => {
    it('is a card until it is clicked, and then opens the dialog with the hosted way first', async () => {
        const w = mountDialog()
        expect(w.get('.dialog-stub').text()).toBe('')

        const dialog = await open(w)

        expect(dialog.find('.chrome-bar--top').text()).toContain('Import into Tandoor')
        expect(dialog.text()).toContain('Create account')
    })

    it('has its two ways as tabs in the header, and the self hosted one asks for the address of the Tandoor', async () => {
        const w = mountDialog()
        const dialog = await open(w)

        const tabs = dialog.findAll('.chrome-bar--top .v-tab')
        expect(tabs.map(t => t.text())).toEqual(['tandoor.dev', 'Self hosted'])

        await tabs[1].trigger('click')
        await w.vm.$nextTick()

        expect(dialog.find('input').exists()).toBe(true)
    })

    it('links the self hosted import only to a web address, never to a script typed into the field', async () => {
        const w = mountDialog()
        const dialog = await open(w)
        await dialog.findAll('.chrome-bar--top .v-tab')[1].trigger('click')
        await w.vm.$nextTick()

        await dialog.get('input').setValue('javascript:alert(1)//')
        expect(dialog.findAll('a[href^="javascript:"]')).toHaveLength(0)

        await dialog.get('input').setValue('https://recipes.example.test')
        expect(dialog.findAll('a').map(a => a.attributes('href'))).toContain(`https://recipes.example.test/recipe/import/?url=${location.href}`)
    })
})
