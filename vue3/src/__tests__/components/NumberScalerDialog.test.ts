/**
 * The small dialog that scales a number (a recipe's servings, an ingredient's amount). Its ÷2 / ×2 are the shared number field's,
 * not a row of its own, so it looks and works like every other scaled number.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {defineComponent} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import NumberScalerDialog from '@/components/inputs/NumberScalerDialog.vue'
import ScalableNumberInput from '@/components/inputs/ScalableNumberInput.vue'

describe('NumberScalerDialog', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    afterEach(() => wrapper?.unmount())

    function mountDialog(props: Record<string, any> = {}, slots: Record<string, string> = {}) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Halve: 'Halve', Double: 'Double', Cancel: 'Cancel', Save: 'Save', Scale: 'Skalieren'}}, missingWarn: false, fallbackWarn: false})
        wrapper = mount(NumberScalerDialog, {
            attachTo: document.body,
            props: {number: 4, title: 'Servings', ...props},
            slots,
            // the dialog's content is teleported and only rendered while open; render it in place
            global: {plugins: [i18n], stubs: {VDialog: {template: '<div class="dialog-stub"><slot /></div>'}, VClosableCardTitle: true}},
        })
        return wrapper
    }
    const saveButton = (w: ReturnType<typeof mount>) => w.findAll('button').find(b => b.text().includes('Save'))!

    it('uses the shared number field, with a single ÷ and ×', () => {
        const w = mountDialog()

        expect(w.findComponent(ScalableNumberInput).exists()).toBe(true)
        expect(w.findAll('.fa-divide')).toHaveLength(1)  // not a second row of ÷2 / ×2 buttons
        expect(w.findAll('.fa-times')).toHaveLength(1)
        expect(w.findAll('[data-test="scale-halve"]')).toHaveLength(1)
        expect(w.findAll('[data-test="scale-double"]')).toHaveLength(1)
        expect(w.get('[data-test="scale-halve"]').find('.fa-divide').exists()).toBe(true)
        expect(w.get('[data-test="scale-double"]').find('.fa-times').exists()).toBe(true)
    })

    // the title used to default to the untranslated English "Number"
    const titleOf = (w: ReturnType<typeof mount>) => w.findComponent({name: 'VClosableCardTitle'}).props('title')

    it('is titled with the translated "Scale" when it is given no title', () => {
        expect(titleOf(mountDialog({title: undefined}))).toBe('Skalieren')
    })

    it('uses the title it is given', () => {
        expect(titleOf(mountDialog({title: 'Servings'}))).toBe('Servings')
        wrapper!.unmount()
        // and it is on screen, in the dialog's real header
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        wrapper = mount(NumberScalerDialog, {attachTo: document.body, props: {number: 4, title: 'Glasses'}, global: {plugins: [i18n], stubs: {VDialog: {template: '<div><slot /></div>'}}}})
        expect(wrapper.get('.v-card-title').text()).toContain('Glasses')
    })

    it('starts at the number it is given', async () => {
        const w = mountDialog({number: 6})
        await flushPromises()

        expect(w.find('input').element.value).toBe('6.00')
        expect(w.findComponent(ScalableNumberInput).props('modelValue')).toBe(6)
        expect(w.emitted('change')).toBeUndefined()

        w.unmount()
        const fraction = mountDialog({number: 2.3456})
        await flushPromises()
        expect(fraction.find('input').element.value).toBe('2.35')
    })

    it('doubling tells the parent the new number, and Save confirms it', async () => {
        const w = mountDialog({number: 4})
        await flushPromises()

        await w.find('[data-test="scale-double"]').trigger('click')
        expect(w.emitted('change')?.at(-1)).toEqual([8])

        await saveButton(w).trigger('click')
        expect(w.emitted('confirm')).toEqual([[8]])
    })

    it('halving tells the parent the new number', async () => {
        const w = mountDialog({number: 4})
        await flushPromises()

        await w.find('[data-test="scale-halve"]').trigger('click')

        expect(w.emitted('change')?.at(-1)).toEqual([2])
    })

    // the footer: nothing is applied until Save, so the way out is Cancel (not "Close"), and extras such as Reset sit on the left
    const footer = (w: ReturnType<typeof mount>) => w.findAll('.v-card-actions button').map(b => b.text())

    it('offers Cancel and Save, in that order, and no Close', () => {
        expect(footer(mountDialog())).toEqual(['Cancel', 'Save'])
    })

    it('Cancel leaves without confirming the number', async () => {
        const w = mountDialog({number: 4})
        await flushPromises()
        await w.find('[data-test="scale-double"]').trigger('click')

        await w.findAll('.v-card-actions button').find(b => b.text() === 'Cancel')!.trigger('click')

        expect(w.emitted('confirm')).toBeUndefined()
    })

    it('puts extra buttons from its actions-start slot on the left, before Cancel and Save', () => {
        const w = mountDialog({}, {'actions-start': '<template #actions-start><button data-test="extra">Reset</button></template>'})

        expect(footer(w)).toEqual(['Reset', 'Cancel', 'Save'])
    })

    it('shows extra content from its extra slot, which can read and set the number', async () => {
        const w = mountDialog({number: 4}, {extra: '<template #extra="scope"><button data-test="slot-set" @click="scope.set(10)">now {{ scope.value }}</button></template>'})
        await flushPromises()
        expect(w.find('[data-test="slot-set"]').text()).toBe('now 4')

        await w.find('[data-test="slot-set"]').trigger('click')

        expect(w.find('input').element.value).toBe('10.00')
        expect(w.emitted('change')?.at(-1)).toEqual([10])
        expect(w.find('[data-test="slot-set"]').text()).toBe('now 10')
    })

    // a dialog the test can open and close, showing its content only while open
    const OpenableDialog = defineComponent({name: 'OpenableDialog', props: ['modelValue'], emits: ['update:modelValue'], template: '<div class="openable"><slot v-if="modelValue" /></div>'})
    function mountOpenable(props: Record<string, any> = {}) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Cancel: 'Cancel', Save: 'Save'}}, missingWarn: false, fallbackWarn: false})
        wrapper = mount(NumberScalerDialog, {attachTo: document.body, props: {number: 4, title: 'Servings', ...props}, global: {plugins: [i18n], stubs: {VDialog: OpenableDialog, VClosableCardTitle: true}}})
        return wrapper
    }
    const setOpen = async (w: ReturnType<typeof mount>, open: boolean) => { await w.findComponent(OpenableDialog).vm.$emit('update:modelValue', open); await flushPromises() }

    // what was changed and then cancelled must not come back the next time the dialog opens
    it('starts over from the current number when it is opened again after Cancel', async () => {
        const w = mountOpenable({number: 4})
        await setOpen(w, true)
        await w.find('[data-test="scale-double"]').trigger('click')
        expect(w.find('input').element.value).toBe('8.00')
        await w.findAll('.v-card-actions button').find(b => b.text() === 'Cancel')!.trigger('click')
        await setOpen(w, false)

        await setOpen(w, true)

        expect(w.find('input').element.value).toBe('4.00')
    })

    it('does not tell the parent anything when it opens again', async () => {
        const w = mountOpenable({number: 4})
        await setOpen(w, true)
        await w.find('[data-test="scale-double"]').trigger('click')
        const changesBefore = w.emitted('change')?.length

        await setOpen(w, false)
        await setOpen(w, true)

        expect(w.emitted('change')?.length).toBe(changesBefore)
    })

    // the emit validators return the number itself, which Vue reads as "invalid" for 0: a zero is a legitimate answer
    it('tells the parent a number of zero without a warning', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const w = mountDialog({number: 0})
        await flushPromises()

        await saveButton(w).trigger('click')

        expect(w.emitted('confirm')).toEqual([[0]])
        expect(warn.mock.calls.filter(call => String(call[0]).includes('Invalid event arguments'))).toEqual([])
        warn.mockRestore()
    })

    // a cleared field is not a zero: saving it scaled the recipe to nothing
    it('cannot be saved while the field is empty', async () => {
        const w = mountDialog({number: 4})
        await flushPromises()

        w.findComponent(ScalableNumberInput).vm.$emit('update:modelValue', null)
        await flushPromises()

        expect(saveButton(w).attributes('disabled')).toBeDefined()
    })
})
