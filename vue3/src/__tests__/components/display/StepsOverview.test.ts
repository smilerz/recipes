/**
 * StepsOverview: the structured step overview should skip steps that have no
 * ingredients (instruction-only steps), while preserving the real step numbers
 * and still showing steps that carry a sub-recipe.
 */
import {describe, it, expect, beforeEach} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'

import {makeUserPreference} from '@/__tests__/factories'
import StepsOverview from '@/components/display/StepsOverview.vue'
import IngredientsTable from '@/components/display/IngredientsTable.vue'

function mountOverview(steps: any[], deviceOverrides: Record<string, any> = {}) {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference() as any
            store.deviceSettings.recipe_overviewExpanded = true // open the panel so its content renders
            Object.assign(store.deviceSettings, deviceOverrides)
        }
    }
    const pinia = createPinia(); pinia.use(prePopulate)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({history: createMemoryHistory(), routes: [
        {path: '/', component: {template: '<div/>'}},
        {path: '/recipe/:id', name: 'RecipeViewPage', component: {template: '<div/>'}},
    ]})
    return mount(StepsOverview, {
        props: {steps, ingredientFactor: 1},
        global: {plugins: [pinia, i18n, router], stubs: {IngredientsTable: true}},
    })
}

const withFood = (id: number, name: string) => ({
    id, name, showAsHeader: true,
    ingredients: [{id: id * 10, food: {id, name: 'food'}, isHeader: false}],
})

describe('StepsOverview hides empty steps', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('skips steps with no ingredients but keeps the real step numbers', () => {
        const steps = [
            withFood(1, 'Marinade'),                                   // step 1 — shown
            {id: 2, name: 'Instructions', showAsHeader: true, ingredients: []}, // step 2 — hidden
            withFood(3, 'Sauce'),                                      // step 3 — shown
        ]
        const html = mountOverview(steps).html()
        expect(html).toContain('1. Marinade')
        expect(html).not.toContain('Instructions')
        expect(html).toContain('3. Sauce') // numbering preserved (not renumbered to 2)
    })

    it('keeps a step that has no own ingredients but carries a sub-recipe', () => {
        const steps = [
            {id: 1, name: 'Sub step', showAsHeader: true, ingredients: [],
             stepRecipe: 9, stepRecipeData: {id: 9, name: 'Base recipe', steps: []}},
        ]
        const html = mountOverview(steps).html()
        expect(html).toContain('1. Sub step')
    })

    it('drops a header-only step that has no real ingredients', () => {
        const steps = [
            {id: 1, name: 'Just a header', showAsHeader: true,
             ingredients: [{id: 11, isHeader: true}]}, // header pseudo-ingredient, no food
        ]
        expect(mountOverview(steps).html()).not.toContain('Just a header')
    })
})

describe('StepsOverview applies step_recipe_scale to embedded sub-recipe ingredients', () => {
    beforeEach(() => setActivePinia(createPinia()))

    function subRecipeStep(scale: number) {
        return {
            id: 1, name: 'Add dough', showAsHeader: true, ingredients: [],
            stepRecipe: 9, stepRecipeScale: scale,
            stepRecipeData: {
                id: 9, name: 'Pie Crust',
                steps: [{id: 90, ingredients: [{id: 900, food: {id: 1, name: 'flour'}, amount: 10, isHeader: false}]}],
            },
        }
    }

    it('scales the sub-recipe ingredient amounts shown in the structured overview card', () => {
        const wrapper = mountOverview([subRecipeStep(0.5)])
        const tables = wrapper.findAllComponents(IngredientsTable)
        // last table is the sub-recipe card's table (first is the step's own, empty, table)
        const subRecipeTable = tables[tables.length - 1]
        expect(subRecipeTable.props('modelValue')[0].amount).toBe(5)
    })

    it('scales the sub-recipe ingredient amounts in the merged summary overview', () => {
        const wrapper = mountOverview([subRecipeStep(0.5)], {recipe_mergeStepOverview: true})
        const tables = wrapper.findAllComponents(IngredientsTable)
        expect(tables).toHaveLength(1)
        expect(tables[0].props('modelValue')[0].amount).toBe(5)
    })
})

describe('StepsOverview merged overview forwards the ingredient menu', () => {
    beforeEach(() => setActivePinia(createPinia()))

    // Merged ("Summary") mode collapses all steps into one table. It must still
    // honour recipe_overviewShowActions so the IngredientContextMenu can appear —
    // the structured mode already does. Guard against the merged table dropping
    // :show-actions (it silently falls back to the false default otherwise).
    it('passes show-actions to the single merged ingredients table', () => {
        const wrapper = mountOverview([withFood(1, 'A')], {
            recipe_mergeStepOverview: true,
            recipe_overviewShowActions: true,
        })
        const tables = wrapper.findAllComponents(IngredientsTable)
        expect(tables).toHaveLength(1) // merged mode renders exactly one table
        expect(tables[0].props('showActions')).toBe(true)
    })
})

// Summary mode is what gets cooked from: one line for each food and unit, with the amounts added up.
describe('StepsOverview merged summary adds up and sorts the ingredients', () => {
    beforeEach(() => setActivePinia(createPinia()))

    const gram = {id: 1, name: 'g'}
    const cup = {id: 2, name: 'cup'}
    const ing = (id: number, foodId: number, foodName: string, amount: number, unit: any = gram, over: Record<string, any> = {}) =>
        ({id, amount, unit, food: {id: foodId, name: foodName}, isHeader: false, ...over})
    const step = (id: number, ingredients: any[], over: Record<string, any> = {}) => ({id, name: `s${id}`, ingredients, ...over})
    const merged = (steps: any[]) => mountOverview(steps, {recipe_mergeStepOverview: true}).getComponent(IngredientsTable).props('modelValue') as any[]
    const lines = (steps: any[]) => merged(steps).map(i => [i.food.name, i.amount, i.unit?.name ?? null])

    it('sums the same food and unit across steps and sub-recipes, and sorts by food name whatever the case', () => {
        const steps = [
            step(1, [ing(1, 10, 'sugar', 100), ing(2, 11, 'Flour', 200)]),
            step(2, [ing(3, 10, 'sugar', 50), ing(4, 12, 'apple', 1, null)]),
            step(3, [], {
                stepRecipeScale: 2,
                stepRecipeData: {id: 9, name: 'Sub', steps: [{id: 90, ingredients: [ing(5, 10, 'sugar', 5), ing(6, 12, 'apple', 2, null)]}]},
            }),
        ]

        expect(lines(steps)).toEqual([['apple', 5, null], ['Flour', 200, 'g'], ['sugar', 160, 'g']])
    })

    it('keeps the same food in another unit on a line of its own', () => {
        const steps = [step(1, [ing(1, 10, 'sugar', 100), ing(2, 10, 'sugar', 2, cup)]), step(2, [ing(3, 10, 'sugar', 1, cup)])]

        expect(lines(steps)).toEqual([['sugar', 100, 'g'], ['sugar', 3, 'cup']])
    })

    it('leaves out headers and lines without a food in the recipe itself', () => {
        const header = ing(2, 11, 'header food', 1, gram, {isHeader: true})
        const steps = [step(1, [ing(1, 10, 'salt', 1), header, {id: 3, amount: 1, food: null, isHeader: false}], {
            stepRecipeData: {id: 9, name: 'Sub', steps: [{id: 90, ingredients: [ing(4, 12, 'sub header', 1, gram, {isHeader: true}), ing(5, 13, 'yeast', 7)]}]},
        })]

        expect(lines(steps)).toEqual([['salt', 1, 'g'], ['yeast', 7, 'g']])
    })

    it('adds up on a copy, so the step keeps its own amount', () => {
        const first = ing(1, 10, 'sugar', 100)
        const steps = [step(1, [first]), step(2, [ing(2, 10, 'sugar', 50)])]

        expect(merged(steps)[0].amount).toBe(150)
        expect(first.amount).toBe(100)
    })
})

describe('StepsOverview Structured / Summary toggle and panel', () => {
    beforeEach(() => setActivePinia(createPinia()))

    const two = () => [withFood(1, 'A'), withFood(2, 'B')]
    const press = async (wrapper: ReturnType<typeof mountOverview>, label: string) => {
        await wrapper.findAll('.v-btn-toggle .v-btn').find(b => b.text() === label)!.trigger('click')
    }

    it('switches between one table per step and one table for all', async () => {
        const wrapper = mountOverview(two(), {recipe_mergeStepOverview: false})
        expect(wrapper.findAllComponents(IngredientsTable)).toHaveLength(2)

        await press(wrapper, 'Summary')
        expect(wrapper.findAllComponents(IngredientsTable)).toHaveLength(1)

        await press(wrapper, 'Structured')
        expect(wrapper.findAllComponents(IngredientsTable)).toHaveLength(2)
    })

    it('starts closed, with no tables, unless the device setting says expanded', () => {
        expect(mountOverview(two(), {recipe_overviewExpanded: false}).findAllComponents(IngredientsTable)).toHaveLength(0)
        expect(mountOverview(two(), {recipe_overviewExpanded: true}).findAllComponents(IngredientsTable)).toHaveLength(2)
    })
})

describe('StepsOverview without steps', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('gives each instance its own empty step list', () => {
        const first = mountOverview(undefined as any)
        const second = mountOverview(undefined as any)
        expect(first.props('steps')).toEqual([])
        expect(second.props('steps')).not.toBe(first.props('steps'))
    })
})
