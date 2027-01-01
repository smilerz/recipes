/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first).
 * StepIngredientSorterDialog: moves one ingredient of a step up or down within the step, or to another step of the recipe.
 */
import {describe, expect, it} from 'vitest'
import {defineComponent, h} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {VDialog} from 'vuetify/components'
import {setTestDisplay} from '@/__tests__/testDisplay'
import StepIngredientSorterDialog from '@/components/dialogs/StepIngredientSorterDialog.vue'

// the real VDialog teleports its content; this one renders it in place
const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})
const ing = (name: string) => ({food: {name}, amount: 1, order: 0, unit: null, note: ''})

async function mountDialog(ingredientIndex: number, stepIngredients = ['Flour', 'Eggs', 'Milk']) {
    const recipe = {steps: [{ingredients: stepIngredients.map(ing)}, {ingredients: [ing('Salt')]}]}
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {First: 'First', Up: 'Up', Down: 'Down', Last: 'Last', Close: 'Close', Move: 'Move'}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(StepIngredientSorterDialog, {
        props: {modelValue: true, step: recipe.steps[0] as any, recipe: recipe as any, stepIndex: 0, ingredientIndex: -1},
        global: {plugins: [i18n], stubs: {VDialog: OpenDialog}},
    })
    // the step editor tells the dialog which ingredient to move by changing the index while the dialog is closed
    await wrapper.setProps({ingredientIndex})
    return {wrapper, recipe}
}

const button = (wrapper: Awaited<ReturnType<typeof mountDialog>>['wrapper'], text: string) => wrapper.findAll('button').find(b => b.text().startsWith(text))!
const names = (ingredients: any[]) => ingredients.map(i => i.food.name)

describe('StepIngredientSorterDialog', () => {
    it('moves the ingredient at the asked place when it is opened there again', async () => {
        const {wrapper, recipe} = await mountDialog(0)
        await button(wrapper, 'Down').trigger('click')
        await wrapper.setProps({modelValue: false})

        await wrapper.setProps({modelValue: true})
        await button(wrapper, 'Last').trigger('click')

        // what is first now is Eggs: it is the one asked for, not Flour, which the dialog moved before
        expect(names(recipe.steps[0].ingredients)).toEqual(['Flour', 'Milk', 'Eggs'])
    })

    it('names the ingredient being moved in its sub title', async () => {
        const {wrapper} = await mountDialog(1)

        expect(wrapper.text()).toContain('Eggs')
    })

    it('moves the ingredient down one place, renumbers the step, and stays open', async () => {
        const {wrapper, recipe} = await mountDialog(0)

        await button(wrapper, 'Down').trigger('click')

        expect(names(recipe.steps[0].ingredients)).toEqual(['Eggs', 'Flour', 'Milk'])
        expect(recipe.steps[0].ingredients.map(i => i.order)).toEqual([0, 1, 2])
        expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    })

    it('moves it to the first and to the last place', async () => {
        const {wrapper, recipe} = await mountDialog(1)

        await button(wrapper, 'First').trigger('click')
        expect(names(recipe.steps[0].ingredients)).toEqual(['Eggs', 'Flour', 'Milk'])

        await button(wrapper, 'Last').trigger('click')
        expect(names(recipe.steps[0].ingredients)).toEqual(['Flour', 'Milk', 'Eggs'])
    })

    it('cannot move the first ingredient up, nor the last one down', async () => {
        const first = (await mountDialog(0)).wrapper
        const last = (await mountDialog(2)).wrapper

        expect(button(first, 'Up').attributes('disabled')).toBeDefined()
        expect(button(first, 'First').attributes('disabled')).toBeDefined()
        expect(button(last, 'Down').attributes('disabled')).toBeDefined()
        expect(button(last, 'Last').attributes('disabled')).toBeDefined()
    })

    it('offers no ordering for a step with one ingredient', async () => {
        const {wrapper} = await mountDialog(0, ['Flour'])

        expect(wrapper.findAll('button').some(b => b.text() === 'First')).toBe(false)
    })

    it('moves it to the end of another step and closes', async () => {
        const {wrapper, recipe} = await mountDialog(1)

        // the buttons of the steps are numbered, the first one is this step (disabled)
        await button(wrapper, '2').trigger('click')

        expect(names(recipe.steps[0].ingredients)).toEqual(['Flour', 'Milk'])
        expect(names(recipe.steps[1].ingredients)).toEqual(['Salt', 'Eggs'])
        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
    })

    it('closes with Close', async () => {
        const {wrapper} = await mountDialog(0)

        await button(wrapper, 'Close').trigger('click')

        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
    })
})

describe('StepIngredientSorterDialog, moving up, step names and phones', () => {
    it('moves the ingredient up one place, renumbers the step, and stays open', async () => {
        const {wrapper, recipe} = await mountDialog(2)

        await button(wrapper, 'Up').trigger('click')

        expect(names(recipe.steps[0].ingredients)).toEqual(['Flour', 'Milk', 'Eggs'])
        expect(recipe.steps[0].ingredients.map(i => i.order)).toEqual([0, 1, 2])
        expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    })

    it('writes the name of a step after its number, and only the number where there is none', async () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const steps = [{name: 'Dough', ingredients: [ing('Flour')]}, {ingredients: []}, {name: 'Filling', ingredients: []}]
        const wrapper = mount(StepIngredientSorterDialog, {
            props: {modelValue: true, step: steps[0] as any, recipe: {steps} as any, stepIndex: 0, ingredientIndex: 0},
            global: {plugins: [i18n], stubs: {VDialog: OpenDialog}},
        })

        const stepButtons = wrapper.findAll('button').map(b => b.text().replace(/\s+/g, ' ')).filter(t => /^\d/.test(t))
        expect(stepButtons).toEqual(['1 Dough', '2', '3 Filling'])
    })

    it.each([
        ['a phone', {mobileBreakpoint: 9999}, true, '100vw'],
        ['a desktop', {mobileBreakpoint: 0}, false, '25vw'],
    ])('on %s the dialog fills the screen or not to match', async (_name, display, fullscreen, width) => {
        setTestDisplay(display)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const steps = [{ingredients: [ing('Flour')]}]
        const wrapper = mount(StepIngredientSorterDialog, {
            props: {modelValue: false, step: steps[0] as any, recipe: {steps} as any, stepIndex: 0, ingredientIndex: 0},
            global: {plugins: [i18n]},
        })

        const dialog = wrapper.findComponent(VDialog)
        expect([dialog.props('fullscreen'), dialog.props('maxWidth')]).toEqual([fullscreen, width])
    })
})
