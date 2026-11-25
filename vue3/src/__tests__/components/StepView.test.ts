/**
 * A step that embeds a recipe uses a fraction of it (step_recipe_scale). The recipe page's Steps Overview already
 * showed that fraction; the embedded recipe under its step showed the full amounts, so one page gave two answers.
 */
import {describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createVuetify} from 'vuetify'
import * as vuetifyComponents from 'vuetify/components'
import * as vuetifyDirectives from 'vuetify/directives'
import {makeIngredient, makeStep} from '@/__tests__/factories'

vi.mock('@vueuse/core', async () => {
    const {ref} = await import('vue')
    return {useStorage: (_key: string, defaultValue: any) => ref(defaultValue)}
})
vi.mock('vue-router', () => ({useRouter: () => ({push: vi.fn()}), useRoute: () => ({query: {}})}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

import StepView from '@/components/display/StepView.vue'

/** the factor each ingredients table was given, in page order */
function factorsOf(step: any, ingredientFactor: number): string[] {
    const pinia = createPinia()
    setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const vuetify = createVuetify({components: vuetifyComponents, directives: vuetifyDirectives})
    const wrapper = mount(StepView, {
        props: {modelValue: step, ingredientFactor},
        global: {
            plugins: [pinia, i18n, vuetify],
            stubs: {
                IngredientsTable: {props: ['modelValue', 'ingredientFactor'], template: '<div class="stub-table" :data-factor="ingredientFactor"/>'},
                Instructions: true,
                Timer: true,
            },
        },
    })
    const factors = wrapper.findAll('.stub-table').map(t => t.attributes('data-factor') as string)
    wrapper.unmount()
    return factors
}

const syrupStep = () => makeStep({id: 70, showIngredientsTable: true, ingredients: [makeIngredient({id: 71, amount: 200})]})
const embedding = (extra: Record<string, any> = {}) => makeStep({
    id: 7, ingredients: [], instruction: '', stepRecipe: 4398,
    stepRecipeData: {id: 4398, name: 'Simple Syrup', steps: [syrupStep()]} as any, ...extra,
})

describe('StepView with an embedded recipe', () => {
    it('scales the embedded recipe by the step\'s scale', () => {
        expect(factorsOf(embedding({stepRecipeScale: 0.5}), 1)).toEqual(['0.5'])
    })

    it('compounds the scale with the recipe\'s own factor', () => {
        expect(factorsOf(embedding({stepRecipeScale: 0.5}), 2)).toEqual(['1'])
    })

    it('leaves the embedded recipe as it was when the step has no scale', () => {
        expect(factorsOf(embedding({stepRecipeScale: undefined}), 2)).toEqual(['2'])
        expect(factorsOf(embedding({stepRecipeScale: 1}), 2)).toEqual(['2'])
    })

    it('does not scale the step\'s own ingredients by the embedded recipe\'s scale', () => {
        const step = embedding({
            stepRecipeScale: 0.5, instruction: 'Mix', showIngredientsTable: true,
            ingredients: [makeIngredient({id: 5, amount: 240})],
        })

        // the step's own table first, then the embedded recipe's
        expect(factorsOf(step, 2)).toEqual(['2', '1'])
    })
})
