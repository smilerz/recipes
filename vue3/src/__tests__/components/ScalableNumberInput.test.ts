/**
 * The number field for things that are scaled (servings): − / + in the field and, by default, ÷ at its left and × at its right.
 * Each part can be turned off; with nothing turned off it is the common case, so that is what the defaults give.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {VNumberInput} from 'vuetify/components'
import {createI18n} from 'vue-i18n'
import ScalableNumberInput from '@/components/inputs/ScalableNumberInput.vue'
import {DIALOG_EDITS_KEY} from '@/composables/useDialogEdits'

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
        expect(w.find('.v-input__prepend [data-test="scale-halve"]').exists()).toBe(true)
        expect(w.find('.v-input__append [data-test="scale-double"]').exists()).toBe(true)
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

    it('rounds to the precision it is given', async () => {
        const w = mountInput({modelValue: 1.2345, precision: 3})

        await double(w).trigger('click')

        expect(w.emitted('update:modelValue')).toEqual([[2.469]])
    })

    it('brings a typed number below the minimum it is given up to it', async () => {
        const w = mountInput({modelValue: 5, min: 3})
        const input = w.find('input')

        await input.trigger('focus')
        await input.setValue('1')
        await input.trigger('blur')
        await flushPromises()

        expect(w.emitted('update:modelValue')?.at(-1)).toEqual([3])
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

    describe('tells the dialog around it about the user\'s edits', () => {
        function mountInDialog(props: Record<string, any> = {}) {
            const markEdited = vi.fn()
            const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Halve: 'Halve', Double: 'Double'}}, missingWarn: false, fallbackWarn: false})
            wrapper = mount(ScalableNumberInput, {attachTo: document.body, props: {modelValue: 4, label: 'Servings', ...props}, global: {plugins: [i18n], provide: {[DIALOG_EDITS_KEY as symbol]: {markEdited, markClean: vi.fn()}}}})
            return {w: wrapper, markEdited}
        }

        it('reports a halving', async () => {
            const {w, markEdited} = mountInDialog()
            await halve(w).trigger('click')

            expect(markEdited).toHaveBeenCalledTimes(1)
        })

        it('reports a step or a typed number in the field', async () => {
            const {w, markEdited} = mountInDialog()
            w.findComponent(VNumberInput).vm.$emit('update:modelValue', 5)
            await flushPromises()

            expect(markEdited).toHaveBeenCalled()
        })

        it('does not report a value the dialog put there', async () => {
            const {w, markEdited} = mountInDialog()
            await w.setProps({modelValue: 8})

            expect(markEdited).not.toHaveBeenCalled()
        })
    })
})
