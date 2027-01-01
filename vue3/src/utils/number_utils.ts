import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";

/**
 * round to the number of decimals specified in user preferences
 * @param num number to round
 */
export function roundDecimals(num: number) {
    let decimals = useUserPreferenceStore().userSettings.ingredientDecimals
    if (decimals === undefined) {
        decimals = 2
    }
    return Number(num.toFixed(decimals))
}

/**
 * drop the stray digits of binary arithmetic (0.30000000000000004 -> 0.3) without rounding away any digit that means something
 * @param num number to clean
 */
export function removeFloatNoise(num: number) {
    const short = Number(num.toFixed(9))
    return Math.abs(num - short) <= 1e-12 * Math.abs(num) ? short : num
}

/**
 * calculates the amount of food, based on the factor and converts it to a fraction if that is the users preference
 * @param amount food amount to calculate based upon
 * @param factor factor to scale food amount by
 * @param useFractions if the returned value should be a fraction or not
 * @returns a rounded number, the whole number as text, or the parts of a fraction (FoodAmount.vue draws them)
 */
export function calculateFoodAmount(amount: number, factor: number, useFractions: boolean = false): number | string | FoodFraction {
    if (useFractions) {
        const [whole, numerator, denominator] = frac(amount * factor, 16, true) as [number, number, number]

        if (whole === 0 && numerator === 0 && denominator === 1) {
            return roundDecimals(amount * factor)
        }

        if (numerator > 0) {
            return {whole, numerator, denominator}
        }

        return whole > 0 ? String(whole) : ''
    } else {
        return roundDecimals(amount * factor)
    }
}

export type FoodFraction = {whole: number, numerator: number, denominator: number}


/* frac.js (C) 2012-present SheetJS -- http://sheetjs.com */

/* https://www.npmjs.com/package/frac Apache license*/
/**
 * calculates the closest approximation of a fraction for a given decimal number
 * @param x decimal number to convert into fraction
 * @param D the maximum denominator to return
 * @param mixed true to return mixed fractions (e.g. 2 1/2) or false to return improper fractions (e.g. 5/2)
 * @returns [quot, num, den] array of numbers, quot is either 0 for improper fractions or the whole number, num is the numerator of the fraction and den the denominator
 */
export function frac(x: number, D: number, mixed: boolean) {
    let n1 = Math.floor(x), d1 = 1;
    let n2 = n1 + 1, d2 = 1;
    if (x !== n1) while (d1 <= D && d2 <= D) {
        let m = (n1 + n2) / (d1 + d2);
        if (x === m) {
            if (d1 + d2 <= D) {
                d1 += d2;
                n1 += n2;
                d2 = D + 1;
            } else if (d1 > d2) d2 = D + 1;
            else d1 = D + 1;
            break;
        } else if (x < m) {
            n2 = n1 + n2;
            d2 = d1 + d2;
        } else {
            n1 = n1 + n2;
            d1 = d1 + d2;
        }
    }
    if (d1 > D) {
        d1 = d2;
        n1 = n2;
    }
    if (!mixed) return [0, n1, d1];
    let q = Math.floor(n1 / d1);
    return [q, n1 - q * d1, d1];
}