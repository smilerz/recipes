import {describe, it, expect, vi} from 'vitest'
import {FDC_PROPERTY_TYPES, fdcFoodUrl, openFdcPage} from '@/utils/fdc'

describe('fdc utils', () => {
    it('builds the FoodData Central nutrient page URL for a food', () => {
        expect(fdcFoodUrl(170567)).toBe('https://fdc.nal.usda.gov/food-details/170567/nutrients')
    })

    it('openFdcPage opens that URL in a new tab', () => {
        const open = vi.spyOn(window, 'open').mockImplementation(() => null)
        openFdcPage(170567)
        expect(open).toHaveBeenCalledWith('https://fdc.nal.usda.gov/food-details/170567/nutrients', '_blank')
        open.mockRestore()
    })
})

describe('the FDC property type table', () => {
    it('has every id once, and names it in the label', () => {
        const ids = FDC_PROPERTY_TYPES.map(type => type.value)

        expect(ids.length).toBeGreaterThan(200)
        expect(new Set(ids).size).toBe(ids.length)
        expect(FDC_PROPERTY_TYPES.filter(type => !type.text.endsWith(`(${type.value})`))).toEqual([])
        expect(FDC_PROPERTY_TYPES.filter(type => !/\S \[[^\]]+\]/.test(type.text))).toEqual([])
    })

    it('has the ids of the four main nutrients under their names', () => {
        const name = (id: number) => FDC_PROPERTY_TYPES.find(type => type.value === id)?.text

        expect([name(1008), name(1003), name(1004), name(1005)]).toEqual([
            'Energy [kcal] (1008)', 'Protein [g] (1003)', 'Total lipid (fat) [g] (1004)', 'Carbohydrate, by difference [g] (1005)',
        ])
    })
})
