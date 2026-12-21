import {describe, expect, it} from 'vitest'
import {appendDishToNote, findPrepGaps, findPrepGapSubs, prepNote, prepServings} from '@/utils/mealplan_prep'
import {makeMealPlan, makeRecipeOverview} from '@/__tests__/factories'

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

// the dish's sub-recipes that are not planned between today and the day of the dish
describe('findPrepGaps', () => {
    const today = new Date(2026, 10, 25, 9)  // Wed 11/25
    const syrup = {id: 2, name: 'Simple syrup'}
    const cordial = {id: 3, name: 'Lime cordial'}
    const related = new Map([[1, [syrup, cordial]]])

    const dish = (id: number, day: number, extra: Record<string, any> = {}) =>
        makeMealPlan({id, recipe: makeRecipeOverview({id: 1}), fromDate: new Date(2026, 10, day, 18), toDate: new Date(2026, 10, day, 18), ...extra})
    const prep = (recipeId: number, fromDay: number, toDay = fromDay) =>
        makeMealPlan({id: 100 + recipeId + fromDay, recipe: makeRecipeOverview({id: recipeId}), fromDate: new Date(2026, 10, fromDay, 12), toDate: new Date(2026, 10, toDay, 12)})

    it('lists the sub-recipes that are not planned, in the recipe\'s order', () => {
        const gaps = findPrepGaps({plans: [dish(10, 27)], related, planned: [], today})

        expect(gaps.get(10)).toEqual(['Simple syrup', 'Lime cordial'])
    })

    it('leaves out a sub-recipe planned before the dish', () => {
        const gaps = findPrepGaps({plans: [dish(10, 27)], related, planned: [prep(2, 26)], today})

        expect(gaps.get(10)).toEqual(['Lime cordial'])
    })

    it('counts a sub-recipe planned on the day of the dish', () => {
        const gaps = findPrepGaps({plans: [dish(10, 27)], related, planned: [prep(2, 27), prep(3, 27)], today})

        expect(gaps.has(10)).toBe(false)
    })

    it('leaves out a sub-recipe that is prepared: its food is on hand, so nothing needs preparing', () => {
        const gaps = findPrepGaps({plans: [dish(10, 27)], related, planned: [], today, prepared: new Set([2])})

        expect(gaps.get(10)).toEqual(['Lime cordial'])
    })

    it('has no gap when every sub-recipe is prepared', () => {
        const gaps = findPrepGaps({plans: [dish(10, 27)], related, planned: [], today, prepared: new Set([2, 3])})

        expect(gaps.has(10)).toBe(false)
    })

    it('counts a sub-recipe planned today', () => {
        const gaps = findPrepGaps({plans: [dish(10, 27)], related, planned: [prep(2, 25), prep(3, 25)], today})

        expect(gaps.has(10)).toBe(false)
    })

    it('does not count a sub-recipe planned yesterday, or after the dish', () => {
        const gaps = findPrepGaps({plans: [dish(10, 27)], related, planned: [prep(2, 24), prep(3, 28)], today})

        expect(gaps.get(10)).toEqual(['Simple syrup', 'Lime cordial'])
    })

    it('counts a prep entry that spans the window', () => {
        const gaps = findPrepGaps({plans: [dish(10, 27)], related, planned: [prep(2, 24, 26), prep(3, 26, 29)], today})

        expect(gaps.has(10)).toBe(false)
    })

    it('ignores a dish that is already in the past', () => {
        const gaps = findPrepGaps({plans: [dish(10, 24)], related, planned: [], today})

        expect(gaps.has(10)).toBe(false)
    })

    it('judges a dish today against today', () => {
        const gaps = findPrepGaps({plans: [dish(10, 25)], related, planned: [prep(2, 25)], today})

        expect(gaps.get(10)).toEqual(['Lime cordial'])
    })

    it('ignores an entry without a recipe, and a recipe without sub-recipes', () => {
        const gaps = findPrepGaps({plans: [makeMealPlan({id: 11, recipe: undefined, title: 'Dinner out'}), dish(12, 27, {recipe: makeRecipeOverview({id: 9})})], related, planned: [], today})

        expect(gaps.size).toBe(0)
    })

    it('judges every dish on its own date', () => {
        const gaps = findPrepGaps({plans: [dish(10, 26), dish(11, 29)], related, planned: [prep(2, 27), prep(3, 27)], today})

        expect(gaps.get(10)).toEqual(['Simple syrup', 'Lime cordial'])  // the prep comes after this dish
        expect(gaps.has(11)).toBe(false)
    })
})

describe('findPrepGapSubs', () => {
    const today = new Date(2026, 10, 25, 9)
    const syrup = {id: 2, name: 'Simple syrup'}
    const cordial = {id: 3, name: 'Lime cordial'}
    const related = new Map([[1, [syrup, cordial]]])
    const dish = (id: number, day: number) =>
        makeMealPlan({id, recipe: makeRecipeOverview({id: 1}), fromDate: new Date(2026, 10, day, 18), toDate: new Date(2026, 10, day, 18)})

    it('gives the sub-recipes themselves (id and name), not only their names', () => {
        const gaps = findPrepGapSubs({plans: [dish(10, 27)], related, planned: [], today})

        expect(gaps.get(10)).toEqual([syrup, cordial])
    })

    it('leaves out what is prepared, as findPrepGaps does', () => {
        const gaps = findPrepGapSubs({plans: [dish(10, 27)], related, planned: [], today, prepared: new Set([2])})

        expect(gaps.get(10)).toEqual([cordial])
    })
})
