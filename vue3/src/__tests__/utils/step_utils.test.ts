/**
 * Splitting a recipe's steps at a delimiter and merging them back into one, used by the recipe editor and the recipe import page.
 * Regression coverage written after the code, not test-first.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {MessageType, useMessageStore} from '@/stores/MessageStore'
import {mergeAllSteps, mergeStep, splitAllSteps, splitStep} from '@/utils/step_utils'

vi.mock('vue-i18n', async () => {
    const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
    return {...actual, useI18n: () => ({t: (key: string) => key})}
})

const settings: {showStepIngredients?: boolean} = {}
vi.mock('@/stores/UserPreferenceStore', () => ({useUserPreferenceStore: () => ({userSettings: settings})}))

type TestStep = { instruction?: string; ingredients?: any[]; showIngredientsTable?: boolean; time?: number }

describe('step_utils', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        useMessageStore().deleteAllMessages()
        settings.showStepIngredients = true
    })

    describe('splitAllSteps', () => {
        it('splits every step at the delimiter and replaces the steps in place', () => {
            const steps: TestStep[] = [{instruction: 'one\ntwo', ingredients: []}, {instruction: 'three', ingredients: []}]
            splitAllSteps(steps, '\n')
            expect(steps.map(s => s.instruction)).toEqual(['one', 'two', 'three'])
        })

        it('keeps all ingredients of a step on the first of the steps it splits into', () => {
            const flour = {food: 'flour'}
            const steps: TestStep[] = [{instruction: 'mix\nbake', ingredients: [flour]}]
            splitAllSteps(steps, '\n')
            expect(steps[0].ingredients).toEqual([flour])
            expect(steps[1].ingredients).toEqual([])
        })

        it('keeps a step that has ingredients and no instruction', () => {
            const salt = {food: 'salt'}
            const steps: TestStep[] = [{instruction: 'one', ingredients: []}, {instruction: '', ingredients: [salt]}]
            splitAllSteps(steps, '\n')
            expect(steps.map(s => [s.instruction, s.ingredients])).toEqual([['one', []], ['', [salt]]])
        })

        it('drops parts that are only whitespace', () => {
            const steps: TestStep[] = [{instruction: 'one\n\n  \ntwo', ingredients: []}]
            splitAllSteps(steps, '\n')
            expect(steps.map(s => s.instruction)).toEqual(['one', 'two'])
        })

        it('splits at a longer delimiter such as a blank line', () => {
            const steps: TestStep[] = [{instruction: 'one\ntwo\n\nthree', ingredients: []}]
            splitAllSteps(steps, '\n\n')
            expect(steps.map(s => s.instruction)).toEqual(['one\ntwo', 'three'])
        })

        it('gives the new steps no time and the ingredients table setting of the user', () => {
            const steps: TestStep[] = [{instruction: 'one\ntwo', ingredients: []}]
            splitAllSteps(steps, '\n')
            expect(steps[1].time).toBe(0)
            expect(steps[1].showIngredientsTable).toBe(true)

            settings.showStepIngredients = false
            const other: TestStep[] = [{instruction: 'one\ntwo', ingredients: []}]
            splitAllSteps(other, '\n')
            expect(other[1].showIngredientsTable).toBe(false)
        })

        it('reports an error and changes nothing when there are no steps', () => {
            splitAllSteps(undefined as any, '\n')
            const messages = useMessageStore().messages
            expect(messages).toHaveLength(1)
            expect(messages[0].type).toBe(MessageType.ERROR)
        })
    })

    describe('splitStep', () => {
        it('splits only the given step and leaves the others where they are', () => {
            const first: TestStep = {instruction: 'a', ingredients: []}
            const middle: TestStep = {instruction: 'b\nc', ingredients: []}
            const last: TestStep = {instruction: 'd', ingredients: []}
            const steps = [first, middle, last]
            splitStep(steps, middle, '\n')
            expect(steps.map(s => s.instruction)).toEqual(['a', 'b', 'c', 'd'])
            expect(steps[0]).toBe(first)
            expect(steps[3]).toBe(last)
        })

        it('keeps the ingredients of the split step on its first part', () => {
            const egg = {food: 'egg'}
            const target: TestStep = {instruction: 'beat\nfry', ingredients: [egg]}
            const steps = [target]
            splitStep(steps, target, '\n')
            expect(steps[0].ingredients).toEqual([egg])
            expect(steps[1].ingredients).toEqual([])
        })

        it('reports an error when there are no steps', () => {
            splitStep(undefined as any, {instruction: 'a\nb'}, '\n')
            const messages = useMessageStore().messages
            expect(messages).toHaveLength(1)
            expect(messages[0].type).toBe(MessageType.ERROR)
        })
    })

    describe('mergeStep', () => {
        it('appends the second instruction on a new line and collects the ingredients of both', () => {
            const merged = mergeStep({instruction: 'one', ingredients: [{id: 1}]} as any, {instruction: 'two', ingredients: [{id: 2}]} as any)
            expect(merged.instruction).toBe('one\ntwo')
            expect(merged.ingredients).toEqual([{id: 1}, {id: 2}])
        })

        it('changes the instruction of the first step only when the second has one', () => {
            const merged = mergeStep({instruction: 'one', ingredients: []} as any, {instruction: '', ingredients: [{id: 2}]} as any)
            expect(merged.instruction).toBe('one')
            expect(merged.ingredients).toEqual([{id: 2}])
        })

        it('returns the first step itself', () => {
            const first = {instruction: 'one', ingredients: []} as any
            expect(mergeStep(first, {instruction: 'two', ingredients: []} as any)).toBe(first)
        })
    })

    describe('mergeAllSteps', () => {
        it('merges all steps into the first one, one instruction per line, with every ingredient', () => {
            const steps: TestStep[] = [
                {instruction: 'one', ingredients: [{id: 1}]},
                {instruction: 'two', ingredients: [{id: 2}]},
                {instruction: 'three'},
            ]
            const merged = mergeAllSteps(steps)
            expect(merged).toHaveLength(1)
            expect(merged[0].instruction).toBe('one\ntwo\nthree')
            expect(merged[0].ingredients).toEqual([{id: 1}, {id: 2}])
        })

        it('says there is nothing to merge, not nothing to split, when there is only one step', () => {
            const steps: TestStep[] = [{instruction: 'one'}]
            expect(mergeAllSteps(steps)).toBe(steps)
            const messages = useMessageStore().messages
            expect(messages).toHaveLength(1)
            expect(messages[0].msg.text).toBe('NoStepsToMerge')
        })
    })
})

describe('step_utils with a blank or missing instruction', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        settings.showStepIngredients = true
    })

    it.each(['\n', '  ', '', undefined])('keeps the step and its ingredients when splitting %j', (instruction) => {
        const flour = {food: 'flour'}
        const step: TestStep = {instruction, ingredients: [flour]}
        const steps: TestStep[] = [step]

        splitStep(steps, step, '\n')

        expect(steps).toHaveLength(1)
        expect(steps[0].ingredients).toEqual([flour])
    })

    it('keeps the name and time on the first of the parts', () => {
        const step = {instruction: 'mix\nbake', ingredients: [], name: 'Dough', time: 20}
        const steps: any[] = [step]

        splitStep(steps, step, '\n')

        expect(steps.map(s => [s.name, s.time])).toEqual([['Dough', 20], [undefined, 0]])
    })

    it('does not write "undefined" when merging into a step without an instruction', () => {
        const merged = mergeStep({ingredients: []} as any, {instruction: 'bake', ingredients: []} as any)

        expect(merged.instruction).toBe('bake')
    })
})

describe('splitting keeps what else a step has', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        settings.showStepIngredients = true
    })

    const kept = {id: 7, order: 0, file: {id: 2}, stepRecipe: 5, showAsHeader: true, showIngredientsTable: false, ingredients: []}

    it.each([['mix', ['mix']], ['mix\n\n', ['mix']], ['mix\nbake', ['mix', 'bake']]])('on the first step of %j', (instruction, parts) => {
        const steps: any[] = [{...kept, instruction}]

        splitAllSteps(steps, '\n')

        expect(steps.map(s => s.instruction)).toEqual(parts)
        expect(steps[0]).toEqual({...kept, instruction: parts[0]})
    })
})

// the server reads steps and ingredients by order, then by id: the order sent has to be the order shown
describe('order after splitting and merging', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        settings.showStepIngredients = true
    })

    const orders = (items: any[]) => items.map(i => i.order)

    it.each([[[0, 0, 0]], [[0, 1, 2]]])('numbers every step by its place after split all, from orders %j', (from) => {
        const steps: any[] = ['a\nb', 'c', 'd'].map((instruction, i) => ({id: i + 1, instruction, order: from[i], ingredients: []}))

        splitAllSteps(steps, '\n')

        expect(steps.map(s => s.instruction)).toEqual(['a', 'b', 'c', 'd'])
        expect(orders(steps)).toEqual([0, 1, 2, 3])
    })

    it('numbers every step by its place after one step is split', () => {
        const steps: any[] = [{instruction: 'a\nb', order: 0}, {instruction: 'c', order: 1}]

        splitStep(steps, steps[0], '\n')

        expect(orders(steps)).toEqual([0, 1, 2])
    })

    const two = () => [
        {instruction: 'a', order: 0, ingredients: [{id: 5, order: 0}, {id: 6, order: 1}]},
        {instruction: 'b', order: 1, ingredients: [{id: 1, order: 0}, {order: 0}]},
    ] as any[]

    it('numbers the ingredients by their place after merge all', () => {
        const [merged] = mergeAllSteps(two())

        expect(merged.ingredients!.map((i: any) => [i.id, i.order])).toEqual([[5, 0], [6, 1], [1, 2], [undefined, 3]])
    })

    it('numbers the ingredients by their place after two steps are merged', () => {
        const [first, second] = two()

        expect(orders(mergeStep(first, second).ingredients)).toEqual([0, 1, 2, 3])
    })
})

describe('splitStep for a step that is not among the steps', () => {
    it('leaves every step as it is', () => {
        const steps = [{instruction: 'a'}, {instruction: 'b'}]

        splitStep(steps, {instruction: 'c\nd'}, '\n')

        expect(steps).toEqual([{instruction: 'a'}, {instruction: 'b'}])
    })
})
