/**
 * The type-check gate: `vue-tsc` may report only the errors listed in type-errors-baseline.json (counted per file and error code,
 * so editing a line above an old error does not fail it). A new error fails; an old one that is fixed fails until it is
 * removed from the baseline, so the list can only shrink.
 */
import {describe, expect, it} from 'vitest'
import {compareToBaseline, countErrors} from '../../../scripts/type-error-baseline.mjs'

const OUTPUT = [
    "src/components/display/MealPlanView.vue(24,22): error TS2322: Type '(a: number) => void' is not assignable to type 'b'.",
    "  Types of parameters 'a' and 'b' are incompatible.",
    "src/components/display/MealPlanView.vue(24,22): error TS2322: Type '(a: number) => void' is not assignable to type 'b'.",
    "src/__tests__/components/PrepGapWarningActions.test.ts(204,63): error TS2339: Property 'props' does not exist on type 'WrapperLike'.",
    "src/__tests__/components/PrepGapWarningActions.test.ts(237,63): error TS2339: Property 'props' does not exist on type 'WrapperLike'.",
    'Found 4 errors.',
].join('\n')

describe('countErrors', () => {
    it('counts errors per file and code by position, once when the same position is printed twice, ignoring detail lines', () => {
        expect(countErrors(OUTPUT)).toEqual({
            'src/components/display/MealPlanView.vue TS2322': 1,
            'src/__tests__/components/PrepGapWarningActions.test.ts TS2339': 2,
        })
    })

    it('counts an error that has no position, such as a project reference that was not built', () => {
        const output = "tsconfig.app.json: error TS6305: Output file '/x/a.d.ts' has not been built from source file '/x/a.ts'.\nerror TS5083: Cannot read file '/x/tsconfig.json'."
        expect(countErrors(output)).toEqual({'(project) TS6305': 1, '(project) TS5083': 1})
    })

    it('reads a file name with spaces', () => {
        expect(countErrors("src/my file.vue(3,4): error TS2304: Cannot find name 'x'.")).toEqual({'src/my file.vue TS2304': 1})
    })

    it('counts nothing for output without errors', () => {
        expect(countErrors('')).toEqual({})
    })
})

describe('compareToBaseline', () => {
    const baseline = {'a.vue TS2322': 1, 'b.ts TS2339': 2}

    it('passes when the errors are exactly the baseline', () => {
        expect(compareToBaseline({...baseline}, baseline)).toEqual({added: [], fixed: []})
    })

    it('reports an error in a new file', () => {
        expect(compareToBaseline({...baseline, 'c.vue TS2304': 1}, baseline).added).toEqual(['c.vue TS2304: 1 new'])
    })

    it('reports more errors of a code in a file that already had some', () => {
        expect(compareToBaseline({...baseline, 'b.ts TS2339': 3}, baseline).added).toEqual(['b.ts TS2339: 1 new'])
    })

    it('reports a baseline error that is gone, so the baseline has to shrink', () => {
        expect(compareToBaseline({'a.vue TS2322': 1}, baseline).fixed).toEqual(['b.ts TS2339: 2 fixed, remove from the baseline'])
    })

    it('reports an error count that went down but not to zero', () => {
        expect(compareToBaseline({...baseline, 'b.ts TS2339': 1}, baseline).fixed).toEqual(['b.ts TS2339: 1 fixed, lower it in the baseline'])
    })
})
