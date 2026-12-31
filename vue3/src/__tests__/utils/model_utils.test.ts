// @vitest-environment node
import {describe, it, expect} from 'vitest'
import {getRecipeIngredients, parseBooleanAnnotation} from '@/utils/model_utils'

// The backend annotates existence checks (shopping_status, has_inventory_status)
// via Exists() → CharField, which serializes to the strings "True"/"False".
// parseBooleanAnnotation normalizes those (and a native boolean) to a boolean.
describe('parseBooleanAnnotation', () => {
    it.each([true, 'True', 'true'])('treats %s as true', (v) => {
        expect(parseBooleanAnnotation(v)).toBe(true)
    })

    it.each([false, 'False', 'false', '', undefined, null, 0, 'anything'])('treats %s as false', (v) => {
        expect(parseBooleanAnnotation(v)).toBe(false)
    })
})

describe('getRecipeIngredients', () => {
    const flour = {id: 1}, egg = {id: 2}
    const recipe = {steps: [{name: 'Dough', showAsHeader: true, ingredients: [flour]}, {name: '', showAsHeader: true, ingredients: [egg]}]} as any
    const t = (key: string) => key

    it('lists the ingredients of every step in order', () => {
        expect(getRecipeIngredients(recipe, t)).toEqual([flour, egg])
    })

    it('puts a header before each step when asked, numbering an unnamed one', () => {
        const result = getRecipeIngredients(recipe, t, {showStepHeaders: true})

        expect(result.map(i => i.isHeader ? i.note : i.id)).toEqual(['Dough', 1, 'Step 2', 2])
    })
})

describe('getRecipeIngredients step headers that are not wanted', () => {
    const flour = {id: 1}, egg = {id: 2}
    const t = (key: string) => key
    const headers = (steps: object[]) => getRecipeIngredients({steps} as any, t, {showStepHeaders: true}).filter(i => i.isHeader).map(i => i.note)
    const other = {name: 'Other', showAsHeader: true, ingredients: [egg]}

    it('has none for a step set not to show as a header', () => {
        expect(headers([{name: 'Dough', showAsHeader: false, ingredients: [flour]}, other])).toEqual(['Other'])
    })

    it('has none for a recipe of one step', () => {
        expect(headers([{name: 'Dough', showAsHeader: true, ingredients: [flour]}])).toEqual([])
    })

    it('has none for a step with no name and no ingredients, but one for a named step with none', () => {
        expect(headers([{name: '', showAsHeader: true, ingredients: []}, {name: 'Rest', showAsHeader: true, ingredients: []}, other])).toEqual(['Rest', 'Other'])
    })
})
