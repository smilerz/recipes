// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { resolveMealplanShoppingAction, mergeShoppingRows, setMergedLineChecked } from '@/utils/mealplan_shopping'

// a new meal plan's "add to shopping" intent always resolves to the editable preview
describe('resolveMealplanShoppingAction', () => {
    it('does nothing when the user does not want shopping', () => {
        expect(resolveMealplanShoppingAction(false)).toEqual({ addshopping: false, openPreview: false })
    })

    it('opens the editable preview when the user wants shopping', () => {
        expect(resolveMealplanShoppingAction(true)).toEqual({ addshopping: false, openPreview: true })
    })
})

// the bulk shopping review's merged view: one line per food and unit across every entry being added
describe('mergeShoppingRows', () => {
    const flour = {id: 1, name: 'flour'}
    const sugar = {id: 2, name: 'sugar'}
    const cup = {id: 10, name: 'cup'}
    const gram = {id: 11, name: 'g'}
    const row = (food: any, unit: any, amount: number, source: string, checked = true) => ({entry: {food, unit, checked}, amount, source})

    it('sums the same food in the same unit across entries and says which recipes it is for', () => {
        const lines = mergeShoppingRows([row(flour, cup, 1, 'Cake'), row(sugar, cup, 2, 'Cake'), row(flour, cup, 2, 'Bread')])

        expect(lines).toHaveLength(2)
        expect(lines[0]).toMatchObject({food: flour, unit: cup, amount: 3, sources: ['Cake', 'Bread']})
        expect(lines[1]).toMatchObject({food: sugar, amount: 2, sources: ['Cake']})
    })

    it('keeps a different unit as its own line, without converting', () => {
        const lines = mergeShoppingRows([row(flour, cup, 1, 'Cake'), row(flour, gram, 200, 'Bread')])

        expect(lines.map(l => [l.unit?.name, l.amount])).toEqual([['cup', 1], ['g', 200]])
    })

    it('merges rows with no unit together, apart from the ones with a unit', () => {
        const lines = mergeShoppingRows([row(flour, null, 1, 'A'), row(flour, null, 2, 'B'), row(flour, cup, 1, 'C')])

        expect(lines.map(l => l.amount)).toEqual([3, 1])
    })

    it('never merges a row that has no food', () => {
        const lines = mergeShoppingRows([row(null, null, 1, 'A'), row(null, null, 1, 'B')])

        expect(lines).toHaveLength(2)
    })

    it('does not leave floating point crumbs in a sum', () => {
        const lines = mergeShoppingRows([row(flour, cup, 0.1, 'A'), row(flour, cup, 0.2, 'B')])

        expect(lines[0].amount).toBe(0.3)
    })

    it('is ticked when every row behind it is, partly ticked when some are, and not when none are', () => {
        expect(mergeShoppingRows([row(flour, cup, 1, 'A', true), row(flour, cup, 1, 'B', true)])[0]).toMatchObject({checked: true, indeterminate: false})
        expect(mergeShoppingRows([row(flour, cup, 1, 'A', true), row(flour, cup, 1, 'B', false)])[0]).toMatchObject({checked: false, indeterminate: true})
        expect(mergeShoppingRows([row(flour, cup, 1, 'A', false), row(flour, cup, 1, 'B', false)])[0]).toMatchObject({checked: false, indeterminate: false})
    })

    it('ticking a line ticks every row behind it, and clearing it clears them', () => {
        const rows = [row(flour, cup, 1, 'A', false), row(flour, cup, 1, 'B', true)]
        const [line] = mergeShoppingRows(rows)

        setMergedLineChecked(line, true)
        expect(rows.map(r => r.entry.checked)).toEqual([true, true])

        setMergedLineChecked(line, false)
        expect(rows.map(r => r.entry.checked)).toEqual([false, false])
    })

    it('says nothing for no rows', () => {
        expect(mergeShoppingRows([])).toEqual([])
    })
})
