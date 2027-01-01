// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { frac, removeFloatNoise } from '@/utils/number_utils'

describe('frac', () => {
    // [number, mixed, the fraction as [whole, numerator, denominator]] with a largest denominator of 16
    it.each([
        ['zero', 0, false, [0, 0, 1]],
        ['a whole number, improper', 3, false, [0, 3, 1]],
        ['a whole number, mixed', 3, true, [3, 0, 1]],
        ['a half', 0.5, false, [0, 1, 2]],
        ['a half, mixed', 0.5, true, [0, 1, 2]],
        ['one and a half, improper', 1.5, false, [0, 3, 2]],
        ['one and a half, mixed', 1.5, true, [1, 1, 2]],
        ['a quarter', 0.25, false, [0, 1, 4]],
        ['a third', 1 / 3, false, [0, 1, 3]],
        ['three quarters', 0.75, false, [0, 3, 4]],
        ['two and three quarters, mixed', 2.75, true, [2, 3, 4]],
        ['an eighth', 0.125, false, [0, 1, 8]],
        ['three sixteenths', 3 / 16, false, [0, 3, 16]],
    ])('writes %s', (_name, value, mixed, expected) => {
        expect(frac(value as number, 16, mixed as boolean)).toEqual(expected)
    })

    it('respects max denominator constraint', () => {
        expect(frac(1 / 7, 8, false)).toEqual([0, 1, 7])
        // 3/16 is exact only with a denominator of 16; held to 8 the nearest is 1/5
        expect(frac(3 / 16, 8, false)).toEqual([0, 1, 5])
    })
})

describe('removeFloatNoise', () => {
    it.each([[0.1 * 3, 0.3], [1.1 * 3, 3.3], [0.9999999999999999, 1], [-0.1 * 3, -0.3], [1000000.1 * 3, 3000000.3]])('writes %s as %s', (given, expected) => {
        expect(removeFloatNoise(given)).toBe(expected)
    })

    it.each([0, 0.125, 1 / 3, 4 / 3, 1e-12, 0.1234567891234, NaN, Infinity])('leaves %s as it is', (given) => {
        expect(removeFloatNoise(given)).toBe(given)
    })
})
