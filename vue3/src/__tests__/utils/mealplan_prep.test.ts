import {describe, expect, it} from 'vitest'
import {appendDishToNote, prepNote, prepServings} from '@/utils/mealplan_prep'

describe('prepServings', () => {
    it('is the sub-recipe\'s own servings scaled by the dish\'s factor', () => {
        // the dish is planned for 2 of a recipe that makes 1, so twice the sub-recipe of 4 servings
        expect(prepServings({subServings: 4, dishServings: 2, dishRecipeServings: 1})).toBe(8)
    })

    it('uses the sub-recipe unscaled when the dish is planned at its own servings', () => {
        expect(prepServings({subServings: 4, dishServings: 4, dishRecipeServings: 4})).toBe(4)
    })

    it('applies the fraction of the sub-recipe a step uses', () => {
        expect(prepServings({subServings: 4, dishServings: 2, dishRecipeServings: 2, stepScale: 0.5})).toBe(2)
    })

    it('rounds to two decimals', () => {
        expect(prepServings({subServings: 1, dishServings: 1, dishRecipeServings: 3})).toBe(0.33)
    })

    it('falls back to a factor of 1 when the dish\'s recipe has no servings', () => {
        expect(prepServings({subServings: 4, dishServings: 2, dishRecipeServings: 0})).toBe(4)
        expect(prepServings({subServings: 4, dishServings: 2, dishRecipeServings: undefined})).toBe(4)
    })

    it('treats a sub-recipe without servings as 1', () => {
        expect(prepServings({subServings: undefined, dishServings: 2, dishRecipeServings: 1})).toBe(2)
    })
})

describe('prep notes', () => {
    const day = new Date(2026, 10, 26)  // 11/26

    it('names the dish and its date, month and day without a weekday', () => {
        expect(prepNote('Daiquiri', day)).toBe('for Daiquiri 11/26')
    })

    it('starts a note when there is none', () => {
        expect(appendDishToNote('', 'Daiquiri', day)).toBe('for Daiquiri 11/26')
        expect(appendDishToNote(undefined, 'Daiquiri', day)).toBe('for Daiquiri 11/26')
    })

    it('adds the next dish to the existing note', () => {
        expect(appendDishToNote('for Pink Flag 11/27', 'Daiquiri', day)).toBe('for Pink Flag 11/27; Daiquiri 11/26')
    })
})
