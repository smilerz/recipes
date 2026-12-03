/**
 * The recipe page's servings dialog: the scaling dialog plus a diameter for round tins, and a way back to the recipe's own servings.
 * Its ÷2 / ×2 are the shared number field's; the diameter stays a plain field.
 */
import {afterEach, describe, expect, it} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import RecipeScalingDialog from '@/components/dialogs/RecipeScalingDialog.vue'
import ScalableNumberInput from '@/components/inputs/ScalableNumberInput.vue'

describe('RecipeScalingDialog', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    afterEach(() => wrapper?.unmount())

    function mountDialog(recipe: Record<string, any> = {servings: 4}, number = 4) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Halve: 'Halve', Double: 'Double', Reset: 'Reset', Save: 'Save', Diameter: 'Diameter'}}, missingWarn: false, fallbackWarn: false})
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

    it('uses the shared number field, with a single ÷ and ×', () => {
        const w = mountDialog()

        expect(w.findComponent(ScalableNumberInput).exists()).toBe(true)
        expect(w.findAll('.fa-divide')).toHaveLength(1)
        expect(w.findAll('.fa-times')).toHaveLength(1)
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

    // the wrapper must not bring a title of its own that hides the plain dialog's translated default

    it('has a diameter field, which is not a scaled number, only for a recipe with a diameter', () => {
        expect(mountDialog({servings: 4, diameter: 20, diameterText: 'cm'}).findAllComponents(ScalableNumberInput)).toHaveLength(1)
        expect(mountDialog({servings: 4, diameter: 20, diameterText: 'cm'}).text()).toContain('Diameter')
        expect(mountDialog({servings: 4}).text()).not.toContain('Diameter')
    })
})
