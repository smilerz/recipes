/**
 * The one control for "I will make this recipe": the same button on the meal plan's Prep section and on the shopping dialog.
 * Its label says what pressing it does next: Prep, and once on, Shop (a food goes back to its shopping line) or Skip (a recipe
 * a step embeds has no line, so it is left out).
 */
import {describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import PrepToggleButton from '@/components/display/PrepToggleButton.vue'

const messages = {Prep: 'Prep', Shop: 'Shop', Skip: 'Skip', PrepItName: 'Prep {name}', ShopForName: 'Shop for {name} instead', SkipName: 'Skip {name}'}

function mountButton(props: Record<string, any>) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: messages}, missingWarn: false, fallbackWarn: false})
    return mount(PrepToggleButton, {props: {name: 'Simple syrup', ...props}, global: {plugins: [i18n]}})
}

describe('PrepToggleButton', () => {
    it('offers Prep when it is off', () => {
        const button = mountButton({modelValue: false, kind: 'food'}).find('[data-test="prep-button"]')

        expect(button.text()).toBe('Prep')
        expect(button.attributes('aria-pressed')).toBe('false')
        expect(button.attributes('aria-label')).toBe('Prep Simple syrup')
    })

    it('offers Shop for a food that is on: back to its shopping line', () => {
        const button = mountButton({modelValue: true, kind: 'food'}).find('[data-test="prep-button"]')

        expect(button.text()).toBe('Shop')
        expect(button.attributes('aria-pressed')).toBe('true')
        expect(button.attributes('aria-label')).toBe('Shop for Simple syrup instead')
    })

    it('offers Skip for a recipe a step embeds that is on, since there is no line to go back to', () => {
        const button = mountButton({modelValue: true, kind: 'embedded'}).find('[data-test="prep-button"]')

        expect(button.text()).toBe('Skip')
        expect(button.attributes('aria-label')).toBe('Skip Simple syrup')
    })

    it('says Prep when an embedded recipe is off, like any other', () => {
        expect(mountButton({modelValue: false, kind: 'embedded'}).find('[data-test="prep-button"]').text()).toBe('Prep')
    })

    // the project's small inline action button: an action-intent colour, tonal, with a leading icon (never a raw colour or an outline)
    it('looks like the project\'s other inline actions: create colour, tonal, with the cooking icon, while off', () => {
        const button = mountButton({modelValue: false, kind: 'food'}).findComponent({name: 'VBtn'})

        expect(button.props('color')).toBe('success')
        expect(button.props('variant')).toBe('tonal')
        expect(button.props('prependIcon')).toBe('fa-solid fa-utensils')
        // what is drawn, not only what was passed
        expect(button.classes()).toContain('text-success')
        expect(button.classes()).toContain('v-btn--variant-tonal')
        expect(button.find('.v-btn__prepend .fa-utensils').exists()).toBe(true)
    })

    it('turns to the cancel colour, with the shopping cart for a food, once on', () => {
        const button = mountButton({modelValue: true, kind: 'food'}).findComponent({name: 'VBtn'})

        expect(button.props('color')).toBe('warning')
        expect(button.props('prependIcon')).toBe('$shopping')
        expect(button.classes()).toContain('text-warning')
        expect(button.classes()).not.toContain('text-success')
        expect(button.find('.v-btn__prepend .fa-utensils').exists()).toBe(false)
    })

    it('uses a cross for a recipe a step embeds, once on, since it goes back to nothing', () => {
        const button = mountButton({modelValue: true, kind: 'embedded'}).findComponent({name: 'VBtn'})

        expect(button.props('prependIcon')).toBe('$close')
        const drawn = (b: typeof button) => b.get('.v-btn__prepend .v-icon').html()
        expect(drawn(button)).not.toBe(drawn(mountButton({modelValue: true, kind: 'food'}).findComponent({name: 'VBtn'})))
        expect(button.classes()).toContain('text-warning')
    })

    it('turns the answer over when pressed', async () => {
        const wrapper = mountButton({modelValue: false, kind: 'food'})

        await wrapper.find('[data-test="prep-button"]').trigger('click')
        expect(wrapper.emitted('update:modelValue')).toEqual([[true]])

        await wrapper.setProps({modelValue: true})
        await wrapper.find('[data-test="prep-button"]').trigger('click')
        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
    })

    it('does nothing when it cannot be changed (a sub-recipe that is already planned)', async () => {
        const wrapper = mountButton({modelValue: true, kind: 'food', disabled: true})

        await wrapper.find('[data-test="prep-button"]').trigger('click')

        expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    })
})
