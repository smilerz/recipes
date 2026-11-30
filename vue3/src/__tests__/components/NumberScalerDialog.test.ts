/**
 * The small dialog that scales a number (a recipe's servings, an ingredient's amount). Its ÷2 / ×2 are the shared number field's,
 * not a row of its own, so it looks and works like every other scaled number.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import NumberScalerDialog from '@/components/inputs/NumberScalerDialog.vue'
import ScalableNumberInput from '@/components/inputs/ScalableNumberInput.vue'

describe('NumberScalerDialog', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    afterEach(() => wrapper?.unmount())

    function mountDialog(props: Record<string, any> = {}) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Halve: 'Halve', Double: 'Double', Close: 'Close', Save: 'Save'}}, missingWarn: false, fallbackWarn: false})
        wrapper = mount(NumberScalerDialog, {
            attachTo: document.body,
            props: {number: 4, title: 'Servings', ...props},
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
    })

    it('starts at the number it is given', async () => {
        const w = mountDialog({number: 6})
        await flushPromises()

        expect(w.find('input').element.value).toBe('6.00')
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
})
