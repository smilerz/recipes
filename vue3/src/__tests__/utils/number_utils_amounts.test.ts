// @vitest-environment node
import {beforeEach, describe, expect, it, vi} from 'vitest'

const settings: {ingredientDecimals?: number} = {}

vi.mock('@/stores/UserPreferenceStore.ts', () => ({
    useUserPreferenceStore: () => ({userSettings: settings}),
}))

import {calculateFoodAmount, roundDecimals} from '@/utils/number_utils'

// regression coverage for code that shipped without tests (not written test-first)
describe('roundDecimals', () => {
    beforeEach(() => {
        settings.ingredientDecimals = 2
    })

    it('rounds to the number of decimals set in the user preferences', () => {
        expect(roundDecimals(1.2349)).toBe(1.23)
        settings.ingredientDecimals = 3
        expect(roundDecimals(1.2346)).toBe(1.235)
    })

    it('rounds to a whole number when the preference is 0', () => {
        settings.ingredientDecimals = 0
        expect(roundDecimals(1.5)).toBe(2)
        expect(roundDecimals(1.4)).toBe(1)
    })

    it('falls back to two decimals when the preference is not set', () => {
        settings.ingredientDecimals = undefined
        expect(roundDecimals(2.34567)).toBe(2.35)
    })

    it('returns a number, not a string, and drops trailing zeros', () => {
        expect(roundDecimals(2)).toBe(2)
        expect(typeof roundDecimals(2.5)).toBe('number')
    })
})

describe('calculateFoodAmount', () => {
    beforeEach(() => {
        settings.ingredientDecimals = 2
    })

    it('scales the amount by the factor and rounds it when fractions are off', () => {
        expect(calculateFoodAmount(2, 1.5)).toBe(3)
        expect(calculateFoodAmount(1, 1 / 3)).toBe(0.33)
    })

    it('does not use fractions unless asked to', () => {
        expect(calculateFoodAmount(0.5, 1, false)).toBe(0.5)
    })

    it('writes a half as a fraction when fractions are on', () => {
        expect(calculateFoodAmount(0.5, 1, true)).toBe(' <sup>1</sup>&frasl;<sub>2</sub>')
    })

    it('writes a mixed number with the whole part first', () => {
        expect(calculateFoodAmount(1, 1.5, true)).toBe('1 <sup>1</sup>&frasl;<sub>2</sub>')
        expect(calculateFoodAmount(2.75, 1, true)).toBe('2 <sup>3</sup>&frasl;<sub>4</sub>')
    })

    it('scales before it makes the fraction', () => {
        expect(calculateFoodAmount(0.25, 2, true)).toBe(' <sup>1</sup>&frasl;<sub>2</sub>')
        expect(calculateFoodAmount(1 / 3, 3, true)).toBe('1')
    })

    it('writes a whole amount without a fraction part', () => {
        expect(calculateFoodAmount(3, 2, true)).toBe('6')
    })

    it('returns the rounded number for zero, which has no fraction', () => {
        expect(calculateFoodAmount(0, 5, true)).toBe(0)
    })

    // the amounts are drawn with v-html: __tests__/sinks.test.ts lists those places on the strength of this
    it.each([true, false])('writes digits and its own fraction tags, whatever it is given (fractions: %s)', useFractions => {
        for (const amount of [0, 0.5, 1.25, 3, -1.5, 1e21, Infinity, NaN, '<img src=x onerror=alert(1)>', '2<b>', null, undefined, {}]) {
            const written = String(calculateFoodAmount(amount as number, 1, useFractions))
            const text = ['<sup>', '</sup>', '<sub>', '</sub>', '&frasl;'].reduce((rest, own) => rest.split(own).join(' '), written)
            expect(text, `for ${String(amount)}`).not.toMatch(/[<>&"']/)
        }
    })
})
