// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { FoodStatsFromJSON } from '@/openapi'

vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key: string) => key }),
}))

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class {},
}))

const shoppingMock = vi.hoisted(() => ({
    addToShopping: vi.fn(),
    removeFromShopping: vi.fn(),
    checkShoppingStatus: vi.fn(),
}))
const inventoryMock = vi.hoisted(() => ({
    addToInventory: vi.fn(),
    removeFromInventory: vi.fn(),
    quickAddToInventory: vi.fn(),
    checkInventoryStatus: vi.fn(),
}))

vi.mock('@/composables/useShoppingActions', () => ({useShoppingActions: () => shoppingMock}))
vi.mock('@/composables/useInventoryActions', () => ({useInventoryActions: () => inventoryMock}))

import {
    FOOD_FILTER_DEFS,
    FOOD_ACTION_DEFS,
    FOOD_STAT_DEFS,
    FOOD_BATCH_ACTIONS,
} from '@/composables/modellist/FoodList'

describe('FoodList config', () => {
    describe('FOOD_FILTER_DEFS', () => {
        // The generated OpenAPI typescript-fetch client exposes request
        // parameters as camelCase properties (e.g. `expiringSoon`) and only
        // maps them to snake_case query strings internally. Passing snake_case
        // keys into `apiFoodList({expiring_soon: 3})` gets silently dropped
        // because the client checks `requestParameters['expiringSoon']`.
        // Every FilterDef.key must match a property on ApiFoodListRequest.
        it('every filter key is a valid ApiFoodListRequest property', () => {
            const validKeys: ReadonlyArray<keyof import('@/openapi').ApiFoodListRequest> = [
                'expired', 'expiringSoon', 'hasChildren', 'hasInventory',
                'hasRecipe', 'hasSubstitute', 'ignoreShopping', 'inShoppingList',
                'inventoryLocation', 'onhand', 'supermarketCategory', 'usedInRecipes',
            ]
            for (const def of FOOD_FILTER_DEFS) {
                expect(validKeys).toContain(def.key as any)
            }
        })
    })

    describe('FOOD_ACTION_DEFS', () => {
        const def = (key: string) => FOOD_ACTION_DEFS.find(a => a.key === key)!

        it('recipe action is hidden when item has no recipe', () => {
            expect(def('recipe').visible!({ recipe: null } as any)).toBe(false)
            expect(def('recipe').visible!({ recipe: 42 } as any)).toBe(true)
        })

        it('shopping action isActive handles string booleans', () => {
            const isActive = (shopping: unknown) => def('shopping').isActive!({ shopping } as any)
            expect([true, 'True', 'true', false, 'False', undefined].map(isActive)).toEqual([true, true, true, false, false, false])
        })

        it('pantry action isActive handles string booleans', () => {
            const isActive = (inInventory: unknown) => def('pantry').isActive!({ inInventory } as any)
            expect([true, 'True', false, 'False', null].map(isActive)).toEqual([true, true, false, false, false])
        })
    })
})

describe('FoodList actions do what they say', () => {
    const action = (key: string) => FOOD_ACTION_DEFS.find(a => a.key === key)!
    const t = (k: string) => k
    const confirm = {} as any
    const ref = {id: 4, name: 'Milk'}

    beforeEach(() => {
        for (const fn of [...Object.values(shoppingMock), ...Object.values(inventoryMock)]) fn.mockReset()
    })

    it('puts a food on the shopping list, and only marks one that is already on it', async () => {
        const off = {...ref, shopping: 'False'} as any
        await action('shopping').handler!(off, {})
        expect(shoppingMock.addToShopping.mock.calls).toEqual([[ref]])
        expect(off.shopping).toBe('True')

        const on = {...ref, shopping: 'True'} as any
        await action('shopping').handler!(on, {})
        expect(shoppingMock.addToShopping).toHaveBeenCalledTimes(1)
        expect(on.shopping).toBe('False')
    })

    for (const [key, field, mock, remove, check] of [
        ['shopping', 'shopping', shoppingMock, 'removeFromShopping', 'checkShoppingStatus'],
        ['pantry', 'inInventory', inventoryMock, 'removeFromInventory', 'checkInventoryStatus'],
    ] as const) {
        it(`takes the ${key} state from the server after a confirmed removal`, async () => {
            const functions = mock as any
            for (const stillThere of [false, true]) {
                functions[remove].mockResolvedValue(true)
                functions[check].mockResolvedValue(stillThere)
                const item = {...ref, [field]: stillThere ? 'False' : 'True'} as any

                expect(await action(key).confirmationHandler!(item, confirm, t)).toBe(true)

                expect(functions[remove]).toHaveBeenLastCalledWith(ref, confirm, t)
                expect(functions[check]).toHaveBeenLastCalledWith(4)
                expect(item[field]).toBe(stillThere ? 'True' : 'False')
            }
        })

        it(`leaves the ${key} state alone when the removal is declined`, async () => {
            const functions = mock as any
            functions[remove].mockResolvedValue(false)
            const item = {...ref, [field]: 'True'} as any

            expect(await action(key).confirmationHandler!(item, confirm, t)).toBe(false)

            expect(item[field]).toBe('True')
            expect(functions[check]).not.toHaveBeenCalled()
        })
    }

    it('quick adds to the pantry through the page\'s dialog, and marks it only when something was added', async () => {
        const dialog = {} as any
        const context = {t, confirmDialog: confirm, extraDialogs: {inventoryQuickAdd: dialog}}
        const item = {...ref, inInventory: 'False'} as any

        inventoryMock.quickAddToInventory.mockResolvedValueOnce(false)
        await action('pantry').handler!(item, {}, context)
        expect(item.inInventory).toBe('False')

        inventoryMock.quickAddToInventory.mockResolvedValueOnce(true)
        await action('pantry').handler!(item, {}, context)
        expect(item.inInventory).toBe('True')
        expect(inventoryMock.quickAddToInventory).toHaveBeenLastCalledWith(ref, dialog, t)
    })

    it('adds nothing to the pantry without the dialog', async () => {
        await action('pantry').handler!({...ref} as any, {})
        await action('pantry').handler!({...ref} as any, {}, {t, confirmDialog: confirm, extraDialogs: {}})
        expect(inventoryMock.quickAddToInventory).not.toHaveBeenCalled()
    })

    it('colours the status toggles by state', () => {
        const colour = (key: string, item: any) => action(key).colorResolver!(item)

        expect([colour('shopping', {shopping: 'True'}), colour('shopping', {shopping: 'False'})]).toEqual(['success', undefined])
        expect([colour('ignore', {ignoreShopping: true}), colour('ignore', {ignoreShopping: false})]).toEqual(['error', undefined])
        expect(colour('pantry', {inInventory: 'True', substituteInventory: true})).toBe('success')
        expect(colour('pantry', {inInventory: 'False', substituteInventory: true})).toBe('warning')
        expect(colour('pantry', {inInventory: 'False'})).toBeUndefined()
    })

    it('sends each route action to its page with the food it was used on', () => {
        const item = {id: 4, name: 'Milk', recipe: {id: 30}} as any
        const routes = FOOD_ACTION_DEFS.filter(a => a.routeName)
            .map(a => [a.key, a.routeName, a.routeParams?.(item, 'Food'), a.routeQuery?.(item)])

        expect(routes).toEqual([
            ['inventory-booking', 'InventoryBookingPage', undefined, {food_id: 4}],
            ['recipe', 'RecipeViewPage', {id: 30}, undefined],
            ['edit', 'ModelEditPage', {model: 'Food', id: 4}, undefined],
            ['move', 'ModelEditPage', {model: 'Food', id: 4}, {tab: 'hierarchy'}],
            ['ingredient-editor', 'IngredientEditorPage', undefined, {food_id: 4}],
            ['delete', 'ModelDeletePage', {model: 'Food', id: 4}, undefined],
        ])
    })

    it('has a stats chip only for numbers the stats response has', () => {
        const stats = FoodStatsFromJSON({onhand: 1, shopping: 2, ignored: 3, inventory: 4, expired: 5, total: 6}) as any
        expect(FOOD_STAT_DEFS.map(d => [d.key, stats[d.key]])).toEqual([['onhand', 1], ['shopping', 2], ['ignored', 3], ['inventory', 4], ['expired', 5]])
    })

    it('offers batch editing', () => {
        expect(FOOD_BATCH_ACTIONS.map(a => a.key)).toEqual(['batchEdit'])
    })
})
