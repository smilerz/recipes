/**
 * StepIngredientsSheet is the bottom sheet of the recipe's phone view that shows the ingredients of one step: the one the reader is in, with
 * previous and next to look at the others. It shows the very table the step shows (the same ingredient objects, so a ticked ingredient is ticked
 * in both) and skips steps that have no ingredients of their own.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
vi.mock('@vueuse/core', async () => {
    const {ref} = await import('vue')
    return {useStorage: (_key: string, defaultValue: any) => ref(defaultValue)}
})
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

import StepIngredientsSheet from '@/components/display/StepIngredientsSheet.vue'

const food = (name: string) => ({food: {id: 1, name}, amount: 1, checked: false})
const STEPS = [
    {id: 1, name: '', ingredients: [food('Flour')]},
    {id: 2, name: 'Syrup', ingredients: []},
    {id: 3, name: 'Bitters', ingredients: [food('Angostura'), food('Orange peel')]},
] as any[]

// shows its content in place while open, like the real sheet (which teleports it)
const SheetStub = defineComponent({
    inheritAttrs: false,
    props: ['modelValue'],
    setup(props, {slots}) { return () => h('div', {class: 'sheet-stub'}, props.modelValue ? slots.default?.() : []) },
})
const TableStub = defineComponent({
    props: ['modelValue', 'ingredientFactor'],
    emits: ['scale'],
    setup(props) { return () => h('div', {class: 'table-stub', 'data-factor': String(props.ingredientFactor)}, (props.modelValue as any[]).map(i => i.food.name).join(',')) },
})

function mountSheet(props: Record<string, any> = {}) {
    setActivePinia(createPinia())
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Step: 'Step', Next: 'Next', Previous: 'Previous', Close: 'Close'}}, missingWarn: false, fallbackWarn: false})
    return mount(StepIngredientsSheet, {
        props: {modelValue: true, steps: STEPS, stepIndex: 0, ingredientFactor: 2, ...props},
        global: {plugins: [i18n], stubs: {VBottomSheet: SheetStub, IngredientsTable: TableStub}},
        attachTo: document.body,
    })
}

const title = (w: ReturnType<typeof mountSheet>) => w.get('[data-test="sheet-title"]').text()
const table = (w: ReturnType<typeof mountSheet>) => w.get('.table-stub')

describe('StepIngredientsSheet', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('shows the ingredients of the step, scaled like the page, with the step number as the title when it has no name', () => {
        const w = mountSheet({stepIndex: 0})

        expect(title(w)).toBe('Step 1')
        expect(table(w).text()).toBe('Flour')
        expect(table(w).attributes('data-factor')).toBe('2')
    })

    it('has the name of the step as the title when it has one', () => {
        expect(title(mountSheet({stepIndex: 2}))).toBe('Bitters')
    })

    it('goes to the next step with ingredients, skipping one without, and back', async () => {
        const w = mountSheet({stepIndex: 0})

        await w.get('[data-test="sheet-next"]').trigger('click')
        expect(w.emitted('update:stepIndex')![0]).toEqual([2])

        await w.setProps({stepIndex: 2})
        expect(table(w).text()).toBe('Angostura,Orange peel')
        await w.get('[data-test="sheet-prev"]').trigger('click')
        expect(w.emitted('update:stepIndex')![1]).toEqual([0])
    })

    it('has no way before the first step with ingredients or after the last', () => {
        const first = mountSheet({stepIndex: 0})
        expect(first.get('[data-test="sheet-prev"]').attributes('disabled')).toBeDefined()
        expect(first.get('[data-test="sheet-next"]').attributes('disabled')).toBeUndefined()

        const last = mountSheet({stepIndex: 2})
        expect(last.get('[data-test="sheet-next"]').attributes('disabled')).toBeDefined()
    })

    it('shows the nearest earlier step with ingredients when the step the reader is in has none of its own', () => {
        const w = mountSheet({stepIndex: 1})

        expect(title(w)).toBe('Step 1')
        expect(table(w).text()).toBe('Flour')
    })

    it('passes on a change of scale from the table', async () => {
        const w = mountSheet()

        w.getComponent(TableStub).vm.$emit('scale', 3)

        expect(w.emitted('scale')![0]).toEqual([3])
        w.getComponent(TableStub).vm.$emit('scale', 0.5)
        expect(w.emitted('scale')).toEqual([[3], [0.5]])
        // only passed on: the sheet neither moves nor closes, and the page's factor is what it was
        expect(w.emitted('update:stepIndex')).toBeUndefined()
        expect(w.emitted('update:modelValue')).toBeUndefined()
        expect(table(w).attributes('data-factor')).toBe('2')
    })

    // the sheet is a DialogShell sheet: its close button is the shell's, after previous and next in the header
    it('closes from the close button of the shell', async () => {
        const w = mountSheet()

        await w.findAll('.chrome-bar--top button').at(-1)!.trigger('click')

        expect(w.emitted('update:modelValue')![0]).toEqual([false])
    })
})
