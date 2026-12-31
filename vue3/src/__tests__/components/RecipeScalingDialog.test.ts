/**
 * The recipe page's servings dialog: the scaling dialog plus a diameter for round tins, and a way back to the recipe's own servings.
 * Its ÷2 / ×2 are the shared number field's; the diameter stays a plain field.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {defineComponent} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import RecipeScalingDialog from '@/components/dialogs/RecipeScalingDialog.vue'
import ScalableNumberInput from '@/components/inputs/ScalableNumberInput.vue'

describe('RecipeScalingDialog', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    afterEach(() => wrapper?.unmount())

    function mountDialog(recipe: Record<string, any> = {servings: 4}, number = 4) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Halve: 'Halve', Double: 'Double', Reset: 'Reset', Cancel: 'Cancel', Save: 'Save', Diameter: 'Diameter', Scale: 'Skalieren'}}, missingWarn: false, fallbackWarn: false})
        wrapper = mount(RecipeScalingDialog, {
            attachTo: document.body,
            props: {recipe: recipe as any, number, title: 'Servings'},
            global: {plugins: [i18n], stubs: {VDialog: {template: '<div class="dialog-stub"><slot /></div>'}, VClosableCardTitle: true}},
        })
        return wrapper
    }
    const button = (w: ReturnType<typeof mount>, text: string) => w.findAll('button').find(b => b.text().includes(text))!
    // the shared number field is a v-number-input too, so the diameter is found by its label
    const diameterField = (w: ReturnType<typeof mount>) => w.findAllComponents({name: 'VNumberInput'}).find(c => c.props('label') === 'Diameter')!

    it('uses the shared number field, with a single ÷ and ×', async () => {
        const w = mountDialog()

        expect(w.findComponent(ScalableNumberInput).exists()).toBe(true)
        expect(w.findAll('.fa-divide')).toHaveLength(1)
        expect(w.findAll('.fa-times')).toHaveLength(1)
        // and the single one of each works on the number
        await flushPromises()
        await w.find('[data-test="scale-halve"]').trigger('click')
        expect(w.emitted('change')?.at(-1)).toEqual([2])
    })

    it('doubling tells the parent the new number, and Save confirms it', async () => {
        const w = mountDialog({servings: 4}, 4)
        await flushPromises()

        await w.find('[data-test="scale-double"]').trigger('click')
        expect(w.emitted('change')?.at(-1)).toEqual([8])

        await button(w, 'Save').trigger('click')
        expect(w.emitted('confirm')).toEqual([[8]])
    })

    it('Reset goes back to the recipe\'s own servings', async () => {
        const w = mountDialog({servings: 4}, 4)
        await flushPromises()
        await w.find('[data-test="scale-double"]').trigger('click')

        await button(w, 'Reset').trigger('click')

        expect(w.emitted('change')?.at(-1)).toEqual([4])
    })

    // regression coverage for behaviour that had no test: the servings follow the tin's area, and Reset puts the diameter back too
    it('changing the diameter scales the servings by the tin\'s area', async () => {
        const w = mountDialog({servings: 4, diameter: 20, diameterText: 'cm'}, 4)
        await flushPromises()

        await diameterField(w).vm.$emit('update:modelValue', 40)

        expect(w.emitted('change')?.at(-1)).toEqual([16])  // twice the diameter, four times the area
    })

    it('rounds the servings from a diameter to two decimals', async () => {
        const w = mountDialog({servings: 4, diameter: 20, diameterText: 'cm'}, 4)
        await flushPromises()

        await diameterField(w).vm.$emit('update:modelValue', 23)

        expect(w.emitted('change')?.at(-1)).toEqual([4 * 1.32])  // (23/20)^2 = 1.3225
    })

    it('Reset also puts the diameter back to the recipe\'s', async () => {
        const w = mountDialog({servings: 4, diameter: 20, diameterText: 'cm'}, 4)
        await flushPromises()
        await diameterField(w).vm.$emit('update:modelValue', 40)

        await button(w, 'Reset').trigger('click')

        expect(diameterField(w).props('modelValue')).toBe(20)
        expect(w.emitted('change')?.at(-1)).toEqual([4])
    })

    it('counts a recipe without servings as one, for the diameter and for Reset', async () => {
        const w = mountDialog({diameter: 20, diameterText: 'cm'}, 6)
        await flushPromises()

        await diameterField(w).vm.$emit('update:modelValue', 40)
        expect(w.emitted('change')?.at(-1)).toEqual([4])

        await button(w, 'Reset').trigger('click')
        expect(w.emitted('change')?.at(-1)).toEqual([1])
    })

    it('has no diameter field for a diameter of zero', () => {
        expect(mountDialog({servings: 4, diameter: 0, diameterText: 'cm'}).text()).not.toContain('Diameter')
    })

    // the wrapper must not bring a title of its own that hides the plain dialog's translated default
    it('is titled with the translated "Scale" when it is given no title, and with its title when it has one', () => {
        const titleOf = (w: ReturnType<typeof mount>) => w.findComponent({name: 'VClosableCardTitle'}).props('title')
        expect(titleOf(mountDialog({servings: 4}, 4))).toBe('Servings')
        wrapper?.unmount()
        wrapper = mount(RecipeScalingDialog, {
            attachTo: document.body,
            props: {recipe: {servings: 4} as any, number: 4},
            global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {Scale: 'Skalieren', Reset: 'Reset', Cancel: 'Cancel', Save: 'Save'}}, missingWarn: false, fallbackWarn: false})], stubs: {VDialog: {template: '<div class="dialog-stub"><slot /></div>'}, VClosableCardTitle: true}},
        })
        expect(titleOf(wrapper)).toBe('Skalieren')
    })

    it('has Reset on the left and Cancel and Save on the right, like the plain scaling dialog', () => {
        expect(mountDialog().findAll('.v-card-actions button').map(b => b.text())).toEqual(['Reset', 'Cancel', 'Save'])
    })

    it('Cancel leaves without confirming the number', async () => {
        const w = mountDialog({servings: 4}, 4)
        await flushPromises()
        await w.find('[data-test="scale-double"]').trigger('click')

        await button(w, 'Cancel').trigger('click')

        expect(w.emitted('confirm')).toBeUndefined()
    })

    // zero is a legitimate answer, but the event checks here read it as "invalid"
    it('tells the parent a number of zero without a warning', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const w = mountDialog({servings: 4}, 0)
        await flushPromises()

        await button(w, 'Save').trigger('click')

        expect(w.emitted('confirm')).toEqual([[0]])
        expect(warn.mock.calls.filter(call => String(call[0]).includes('Invalid event arguments'))).toEqual([])
        warn.mockRestore()
    })

    // a dialog the test can open and close, showing its content only while open
    const OpenableDialog = defineComponent({name: 'OpenableDialog', props: ['modelValue'], emits: ['update:modelValue'], template: '<div class="openable"><slot v-if="modelValue" /></div>'})
    const setOpen = async (w: ReturnType<typeof mount>, open: boolean) => { await w.findComponent(OpenableDialog).vm.$emit('update:modelValue', open); await flushPromises() }

    it('starts over, servings and diameter, when it is opened again after Cancel', async () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Cancel: 'Cancel', Save: 'Save', Reset: 'Reset', Diameter: 'Diameter'}}, missingWarn: false, fallbackWarn: false})
        const w = mount(RecipeScalingDialog, {attachTo: document.body, props: {recipe: {servings: 4, diameter: 20, diameterText: 'cm'} as any, number: 4, title: 'Servings'}, global: {plugins: [i18n], stubs: {VDialog: OpenableDialog, VClosableCardTitle: true}}})
        wrapper = w
        await setOpen(w, true)
        await diameterField(w).vm.$emit('update:modelValue', 40)
        expect(w.findComponent(ScalableNumberInput).props('modelValue')).toBe(16)
        await button(w, 'Cancel').trigger('click')
        await setOpen(w, false)

        await setOpen(w, true)

        expect(w.findComponent(ScalableNumberInput).props('modelValue')).toBe(4)
        expect(diameterField(w).props('modelValue')).toBe(20)
    })

    it('has a diameter field, which is not a scaled number, only for a recipe with a diameter', () => {
        expect(mountDialog({servings: 4, diameter: 20, diameterText: 'cm'}).findAllComponents(ScalableNumberInput)).toHaveLength(1)
        expect(mountDialog({servings: 4, diameter: 20, diameterText: 'cm'}).text()).toContain('Diameter')
        expect(mountDialog({servings: 4}).text()).not.toContain('Diameter')
    })
})
