/**
 * FoodAmount is a food's scaled amount as it is read: a number, or a fraction written with a raised numerator and a lowered denominator.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'

const settings: {ingredientDecimals?: number, useFractions?: boolean} = {}

vi.mock('@/stores/UserPreferenceStore.ts', () => ({
    useUserPreferenceStore: () => ({userSettings: settings}),
}))

import FoodAmount from '@/components/display/FoodAmount.vue'

/** what the component puts into the element around it (a table cell, say), without Vue's placeholder comments */
function written(amount: number, factor = 1) {
    const wrapper = mount({components: {FoodAmount}, template: `<div><food-amount :amount="${amount}" :factor="${factor}"></food-amount></div>`})
    const copy = wrapper.element.cloneNode(true) as HTMLElement
    Array.from(copy.childNodes).filter(node => node.nodeType === Node.COMMENT_NODE).forEach(node => node.remove())
    return copy.innerHTML
}

describe('FoodAmount', () => {
    beforeEach(() => {
        settings.ingredientDecimals = 2
        settings.useFractions = true
    })

    it('writes a fraction as a raised numerator, a fraction slash and a lowered denominator', () => {
        expect(written(0.5)).toBe(' <sup>1</sup>\u2044<sub>2</sub>')
    })

    it('writes a mixed number with the whole part first', () => {
        expect(written(1, 1.5)).toBe('1 <sup>1</sup>\u2044<sub>2</sub>')
    })

    it('writes a whole amount and zero without a fraction part', () => {
        expect(written(3, 2)).toBe('6')
        expect(written(0, 5)).toBe('0')
    })

    it('writes the rounded decimal number when fractions are off', () => {
        settings.useFractions = false

        expect(written(1, 1 / 3)).toBe('0.33')
        expect(written(0.5)).toBe('0.5')
    })
})
