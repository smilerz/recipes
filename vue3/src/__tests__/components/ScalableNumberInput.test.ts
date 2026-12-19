/**
 * The number field for things that are scaled (servings): − / + in the field and, by default, ÷ at its left and × at its right.
 * Each part can be turned off; with nothing turned off it is the common case, so that is what the defaults give.
 */
import {afterEach, describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import ScalableNumberInput from '@/components/inputs/ScalableNumberInput.vue'

describe('ScalableNumberInput', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    afterEach(() => wrapper?.unmount())

    function mountInput(props: Record<string, any> = {}) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Halve: 'Halve', Double: 'Double'}}, missingWarn: false, fallbackWarn: false})
        wrapper = mount(ScalableNumberInput, {attachTo: document.body, props: {modelValue: 4, label: 'Servings', ...props}, global: {plugins: [i18n]}})
        return wrapper
    }
    const halve = (w: ReturnType<typeof mount>) => w.find('[data-test="scale-halve"]')
    const double = (w: ReturnType<typeof mount>) => w.find('[data-test="scale-double"]')

    it('has ÷ and × at the ends and − / + in the field, with nothing to turn on', () => {
        const w = mountInput()

        expect(halve(w).exists()).toBe(true)
        expect(double(w).exists()).toBe(true)
        expect(w.find('[data-testid="increment"]').exists()).toBe(true)
        expect(w.find('[data-testid="decrement"]').exists()).toBe(true)
        expect(halve(w).attributes('aria-label')).toBe('Halve')
        expect(double(w).attributes('aria-label')).toBe('Double')
    })

    it('says on hover what ÷ and × do', () => {
        const w = mountInput()

        expect(halve(w).attributes('title')).toBe('Halve')
        expect(double(w).attributes('title')).toBe('Double')
    })

    it('shows the label it is given', () => {
        expect(mountInput({label: 'Servings'}).text()).toContain('Servings')
    })

    it('halves the number', async () => {
        const w = mountInput({modelValue: 4})

        await halve(w).trigger('click')

        expect(w.emitted('update:modelValue')).toEqual([[2]])
    })

    it('doubles the number', async () => {
        const w = mountInput({modelValue: 4})

        await double(w).trigger('click')

        expect(w.emitted('update:modelValue')).toEqual([[8]])
    })

    it('rounds to the precision, so halving and doubling leave no stray digits', async () => {
        const w = mountInput({modelValue: 0.333})

        await double(w).trigger('click')

        expect(w.emitted('update:modelValue')).toEqual([[0.67]])
    })

    it('has no ÷ and × when they are turned off', () => {
        const w = mountInput({halveDouble: false})

        expect(halve(w).exists()).toBe(false)
        expect(double(w).exists()).toBe(false)
        expect(w.find('[data-testid="increment"]').exists()).toBe(true)
    })

    it('has no − / + when they are turned off', () => {
        const w = mountInput({stepper: false})

        expect(w.find('[data-testid="increment"]').exists()).toBe(false)
        expect(halve(w).exists()).toBe(true)
    })

    it('does nothing to an empty field', async () => {
        const w = mountInput({modelValue: null})

        await double(w).trigger('click')

        expect(w.emitted('update:modelValue')).toBeUndefined()
    })

    it('disables ÷ and × along with the field', () => {
        const w = mountInput({disabled: true})

        expect(halve(w).attributes('disabled')).toBeDefined()
        expect(double(w).attributes('disabled')).toBeDefined()
        expect(w.find('input').attributes('disabled')).toBeDefined()
    })
})
