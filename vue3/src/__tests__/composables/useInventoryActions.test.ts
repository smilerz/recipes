import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {ref} from 'vue'
import {Settings} from 'luxon'

import {apiMock, resetApiMock} from '../api-mock'

vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: vi.fn(), replace: vi.fn()}),
}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
vi.mock('vue-i18n', () => ({useI18n: () => ({t: (k: string) => k})}))
vi.mock('@vueuse/core', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useStorage: (_k: string, d: any) => ref(d),
    useClipboard: () => ({copy: vi.fn(), copied: ref(false)}),
    useWakeLock: () => ({request: vi.fn(), release: vi.fn()}),
}))
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

import {announcePantryAdd, useInventoryActions} from '@/composables/useInventoryActions'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

const LOCATIONS = [{id: 1, name: 'Kitchen', household: {id: 1, name: 'Home'}}]

// DEFECT-01 class regression (see pantry_utils.test.ts): date-only `expires` is delivered by the
// API as a UTC-midnight Date. The toast must read it by its calendar date, not shift it to the
// previous day for a viewer in a timezone behind UTC.
describe('announcePantryAdd', () => {
    let prevZone: any
    beforeEach(() => {
        setActivePinia(createPinia())
        prevZone = Settings.defaultZone
        Settings.defaultZone = 'America/Chicago'  // UTC-5/6
    })
    afterEach(() => { Settings.defaultZone = prevZone })

    it('shows the stored calendar day, not the day before', () => {
        const t = vi.fn((_k: string, params?: any) => params?.date ?? _k)
        announcePantryAdd('Flour', new Date('2026-07-16T00:00:00Z'), t)

        const dateArg = t.mock.calls.find(([key]) => key === 'ExpiresOn')?.[1]?.date
        expect(dateArg).toContain('2026')
        expect(dateArg).toMatch(/\b16\b/)
        expect(dateArg).not.toMatch(/\b15\b/)
    })
})

describe('markOutToList', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    const t = (k: string) => k

    it('zeroes the lot amount and adds the food to the shopping list', async () => {
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({})
        apiMock.apiShoppingListEntryCreate.mockResolvedValue({id: 5})

        const {markOutToList} = useInventoryActions()
        const ok = await markOutToList({id: 7, food: {id: 42, name: 'Flour'}, amount: 3}, t)

        expect(ok).toBe(true)
        expect(apiMock.apiInventoryEntryPartialUpdate).toHaveBeenCalledWith(
            expect.objectContaining({id: 7, patchedInventoryEntry: expect.objectContaining({amount: 0})}),
        )
        expect(apiMock.apiShoppingListEntryCreate).toHaveBeenCalledWith(
            expect.objectContaining({shoppingListEntry: expect.objectContaining({food: expect.objectContaining({id: 42})})}),
        )
    })

    it("shops the lot's original amount and unit", async () => {
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({})
        apiMock.apiShoppingListEntryCreate.mockResolvedValue({id: 5})
        const unit = {id: 2, name: 'kg'} as any

        await useInventoryActions().markOutToList({id: 7, food: {id: 42, name: 'Flour'}, amount: 2.5, unit}, t)

        expect(apiMock.apiShoppingListEntryCreate).toHaveBeenCalledWith(
            {shoppingListEntry: {food: {id: 42, name: 'Flour'}, amount: 2.5, unit}},
        )
    })

    it('offers an undo action that restores the lot and removes the shopping entry', async () => {
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({})
        apiMock.apiShoppingListEntryCreate.mockResolvedValue({id: 5})
        apiMock.apiShoppingListEntryDestroy.mockResolvedValue({})

        const store = useMessageStore()
        const addSpy = vi.spyOn(store, 'addMessage')
        const onChange = vi.fn()

        const {markOutToList} = useInventoryActions()
        await markOutToList({id: 7, food: {id: 42, name: 'Flour'}, amount: 3}, t, onChange)

        const action = addSpy.mock.calls.at(-1)![4] as {label: string, callback: () => Promise<void>}
        expect(action.label).toBeTruthy()
        expect(action.label).toBe('Undo')

        apiMock.apiInventoryEntryPartialUpdate.mockClear()
        await action.callback()

        // restores the original amount and deletes the shopping entry it created
        expect(apiMock.apiInventoryEntryPartialUpdate).toHaveBeenCalledWith(
            expect.objectContaining({id: 7, patchedInventoryEntry: expect.objectContaining({amount: 3})}),
        )
        expect(apiMock.apiShoppingListEntryDestroy).toHaveBeenCalledWith({id: 5})
        expect(onChange).toHaveBeenCalled()
    })

    it('returns false and does not add to the list when the zero-out fails', async () => {
        apiMock.apiInventoryEntryPartialUpdate.mockRejectedValue(new Error('boom'))

        const {markOutToList} = useInventoryActions()
        const ok = await markOutToList({id: 7, food: {id: 42, name: 'Flour'}, amount: 3}, t)

        expect(ok).toBe(false)
        expect(apiMock.apiShoppingListEntryCreate).not.toHaveBeenCalled()
    })

    it('rolls back the zeroed amount when adding to the shopping list fails', async () => {
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValueOnce({})
        apiMock.apiShoppingListEntryCreate.mockRejectedValue(new Error('boom'))

        const {markOutToList} = useInventoryActions()
        const ok = await markOutToList({id: 7, food: {id: 42, name: 'Flour'}, amount: 3}, t)

        expect(ok).toBe(false)
        // the lot must not be left permanently zeroed just because the shopping-list step failed
        expect(apiMock.apiInventoryEntryPartialUpdate).toHaveBeenLastCalledWith(
            expect.objectContaining({id: 7, patchedInventoryEntry: expect.objectContaining({amount: 3})}),
        )
    })
})

describe('removeFromInventory', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    const t = (k: string) => k

    function mockConfirmDialog(confirmResult: boolean, selectedIds: number[]) {
        return {
            open: vi.fn().mockResolvedValue(confirmResult),
            setEntries: vi.fn(),
            selectedEntryIds: ref(selectedIds),
        } as any
    }

    it('returns false when every delete in the confirmed batch fails', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [{id: 1, amount: 2}, {id: 2, amount: 1}]})
        apiMock.apiInventoryEntryDestroy.mockRejectedValue(new Error('boom'))

        const confirmDialog = mockConfirmDialog(true, [1, 2])
        const {removeFromInventory} = useInventoryActions()
        const result = await removeFromInventory({id: 42, name: 'Flour'}, confirmDialog, t)

        expect(result).toBe(false)
    })

    it('returns true when at least one delete succeeds', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [{id: 1, amount: 2}]})
        apiMock.apiInventoryEntryDestroy.mockResolvedValue({})

        const confirmDialog = mockConfirmDialog(true, [1])
        const {removeFromInventory} = useInventoryActions()
        const result = await removeFromInventory({id: 42, name: 'Flour'}, confirmDialog, t)

        expect(result).toBe(true)
    })
})

describe('manageInventory', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('ICM-01: calls dialog.openManage with the food id', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        const mockDialog = {openManage: vi.fn().mockResolvedValue({hasEntries: true})}
        const {manageInventory} = useInventoryActions()
        await manageInventory({id: 42, name: 'Flour'}, mockDialog as any, (k: string) => k)
        expect(mockDialog.openManage).toHaveBeenCalledWith(
            expect.objectContaining({foodId: 42})
        )
        expect(mockDialog.openManage).toHaveBeenCalledTimes(1)
        expect(mockDialog.openManage.mock.calls[0]).toEqual([{
            title: 'Pantry: Flour', foodId: 42, foodName: 'Flour',
            locations: [{value: 1, label: 'Kitchen', household: {id: 1, name: 'Home'}, isFreezer: false}],
            defaultLocationId: null, amount: 1, unit: null, shelfLifeDays: undefined, shelfLifeDaysFrozen: undefined,
        }])
    })

    it('ICM-01: returns true when dialog reports hasEntries=true', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        const mockDialog = {openManage: vi.fn().mockResolvedValue({hasEntries: true})}
        const {manageInventory} = useInventoryActions()
        const result = await manageInventory({id: 42, name: 'Flour'}, mockDialog as any, (k: string) => k)
        expect(result).toBe(true)
    })

    it('ICM-01: returns false when dialog reports hasEntries=false', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        const mockDialog = {openManage: vi.fn().mockResolvedValue({hasEntries: false})}
        const {manageInventory} = useInventoryActions()
        const result = await manageInventory({id: 42, name: 'Flour'}, mockDialog as any, (k: string) => k)
        expect(result).toBe(false)
    })

    it('ICM-02: forwards the food name so manage-mode create sends a non-blank food.name', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        const mockDialog = {openManage: vi.fn().mockResolvedValue({hasEntries: true})}
        const {manageInventory} = useInventoryActions()
        await manageInventory({id: 42, name: 'Flour'}, mockDialog as any, (k: string) => k)
        expect(mockDialog.openManage).toHaveBeenCalledWith(
            expect.objectContaining({foodName: 'Flour'})
        )

        // the name is the food's, whichever food it is
        await manageInventory({id: 7, name: 'Oats', shelfLifeDays: 30, shelfLifeDaysFrozen: 120}, mockDialog as any, (k: string) => k,
            {amount: 3, unit: {id: 2, name: 'kg'} as any})
        expect(mockDialog.openManage).toHaveBeenLastCalledWith(expect.objectContaining({
            foodId: 7, foodName: 'Oats', title: 'Pantry: Oats', amount: 3, unit: {id: 2, name: 'kg'}, shelfLifeDays: 30, shelfLifeDaysFrozen: 120,
        }))
    })

    it('ICM-02: forwards location household so manage-mode create sends inventory_location.household', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        const mockDialog = {openManage: vi.fn().mockResolvedValue({hasEntries: true})}
        const {manageInventory} = useInventoryActions()
        await manageInventory({id: 42, name: 'Flour'}, mockDialog as any, (k: string) => k)
        const arg = mockDialog.openManage.mock.calls[0][0]
        expect(arg.locations[0]).toEqual(
            expect.objectContaining({value: 1, household: {id: 1, name: 'Home'}})
        )

        // each location keeps its own household and whether it is a freezer
        apiMock.apiInventoryLocationList.mockResolvedValue({results: [
            ...LOCATIONS,
            {id: 2, name: 'Chest', isFreezer: true, household: {id: 9, name: 'Cabin'}},
        ]})
        await manageInventory({id: 42, name: 'Flour'}, mockDialog as any, (k: string) => k)
        expect(mockDialog.openManage.mock.calls[1][0].locations).toEqual([
            {value: 1, label: 'Kitchen', household: {id: 1, name: 'Home'}, isFreezer: false},
            {value: 2, label: 'Chest', household: {id: 9, name: 'Cabin'}, isFreezer: true},
        ])
    })
})


describe('quickAddToInventory FR-D6 snackbar', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    const t = (k: string, params?: any) => (params ? `${k}:${JSON.stringify(params)}` : k)

    function fakeDialog() {
        return {open: vi.fn().mockResolvedValue({locationId: 1, amount: 1, unit: null}), openManage: vi.fn()}
    }

    it('announces the food and its (auto-set) expiry after a successful add', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        apiMock.apiInventoryEntryCreate.mockResolvedValue({id: 99, expires: new Date('2026-07-21T00:00:00')})
        const store = useMessageStore()
        const addSpy = vi.spyOn(store, 'addMessage')

        const {quickAddToInventory} = useInventoryActions()
        const ok = await quickAddToInventory({id: 42, name: 'Milk'}, fakeDialog() as any, t)

        expect(ok).toBe(true)
        const msg = addSpy.mock.calls.find(c => JSON.stringify(c[1] ?? '').includes('AddedToPantry'))
        expect(msg).toBeTruthy()
        expect(JSON.stringify(msg![1])).toContain('Milk')
        expect(JSON.stringify(msg![1])).toContain('ExpiresOn')  // the expiry line is surfaced
    })

    it('announces without an expiry line when the lot is undated', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        apiMock.apiInventoryEntryCreate.mockResolvedValue({id: 99, expires: null})
        const store = useMessageStore()
        const addSpy = vi.spyOn(store, 'addMessage')

        const {quickAddToInventory} = useInventoryActions()
        await quickAddToInventory({id: 42, name: 'Salt'}, fakeDialog() as any, t)

        const msg = addSpy.mock.calls.find(c => JSON.stringify(c[1] ?? '').includes('AddedToPantry'))
        expect(msg).toBeTruthy()
        expect(JSON.stringify(msg![1])).not.toContain('ExpiresOn')
    })
})


describe('getDefaultLocation', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('returns the saved location', () => {
        const saved = {id: 1, name: 'Kitchen', household: {id: 1, name: 'Home'}}
        const {getDefaultLocation, setDefaultLocation} = useInventoryActions()
        setDefaultLocation(saved)

        expect(getDefaultLocation()).toEqual(saved)
    })

    it('returns null when nothing is saved', () => {
        expect(useInventoryActions().getDefaultLocation()).toBeNull()
    })

    it('forgets a saved location that has no household, a stale reference from before locations had one', () => {
        const store = useUserPreferenceStore()
        store.deviceSettings.food_defaultInventoryLocation = {id: 1, name: 'Kitchen'} as any

        expect(useInventoryActions().getDefaultLocation()).toBeNull()
        expect(store.deviceSettings.food_defaultInventoryLocation).toBeNull()
    })
})


describe('quickAddToInventory', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    const t = (k: string) => k
    const food = {id: 42, name: 'Milk', shelfLifeDays: 7, shelfLifeDaysFrozen: 90}

    function dialogAnswering(answer: any) {
        return {open: vi.fn().mockResolvedValue(answer), openManage: vi.fn()}
    }

    it('says so and does not open the dialog when the locations cannot be loaded', async () => {
        apiMock.apiInventoryLocationList.mockRejectedValue(new Error('offline'))
        const addError = vi.spyOn(useMessageStore(), 'addError')
        const dialog = dialogAnswering(null)

        const ok = await useInventoryActions().quickAddToInventory(food, dialog as any, t)

        expect(ok).toBe(false)
        expect(addError).toHaveBeenCalled()
        expect(dialog.open).not.toHaveBeenCalled()
    })

    it('says so and does not open the dialog when the household has no locations', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: []})
        const addError = vi.spyOn(useMessageStore(), 'addError')
        const dialog = dialogAnswering(null)

        const ok = await useInventoryActions().quickAddToInventory(food, dialog as any, t)

        expect(ok).toBe(false)
        expect(addError).toHaveBeenCalledWith(expect.anything(), 'NoInventoryLocations')
        expect(dialog.open).not.toHaveBeenCalled()
    })

    it('offers the saved location, the caller amount and unit, and the shelf life of the food', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        const dialog = dialogAnswering(null)
        const actions = useInventoryActions()
        actions.setDefaultLocation({id: 1, name: 'Kitchen', household: {id: 1, name: 'Home'}})
        const unit = {id: 3, name: 'cup'}

        await actions.quickAddToInventory(food, dialog as any, t, {amount: 2, unit: unit as any})

        expect(dialog.open).toHaveBeenCalledWith(expect.objectContaining({
            defaultLocationId: 1, amount: 2, unit, shelfLifeDays: 7, shelfLifeDaysFrozen: 90,
            locations: [{value: 1, label: 'Kitchen', isFreezer: false}],
        }))
    })

    it('adds nothing and keeps the saved location when the dialog is cancelled', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        const actions = useInventoryActions()
        const saved = {id: 9, name: 'Garage', household: {id: 1, name: 'Home'}}
        actions.setDefaultLocation(saved)

        const ok = await actions.quickAddToInventory(food, dialogAnswering(null) as any, t)

        expect(ok).toBe(false)
        expect(apiMock.apiInventoryEntryCreate).not.toHaveBeenCalled()
        expect(actions.getDefaultLocation()).toEqual(saved)
    })

    it('adds the lot at the chosen location and saves that location as the default', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        apiMock.apiInventoryEntryCreate.mockResolvedValue({id: 99, expires: null})
        const actions = useInventoryActions()

        const ok = await actions.quickAddToInventory(food, dialogAnswering({locationId: 1, amount: 3, unit: null, expires: null}) as any, t)

        expect(ok).toBe(true)
        expect(apiMock.apiInventoryEntryCreate).toHaveBeenCalledWith({
            inventoryEntry: expect.objectContaining({
                food: {id: 42, name: 'Milk'}, amount: 3, unit: null, expires: null,
                inventoryLocation: expect.objectContaining({id: 1}),
            }),
        })
        expect(actions.getDefaultLocation()).toEqual({id: 1, name: 'Kitchen', household: {id: 1, name: 'Home'}})
    })

    it.each([400, 404])('forgets the saved location and reports the error when the add answers %i', async (status) => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        apiMock.apiInventoryEntryCreate.mockRejectedValue({response: {status}})
        const store = useMessageStore()
        const addError = vi.spyOn(store, 'addError')
        const addMessage = vi.spyOn(store, 'addMessage')
        const actions = useInventoryActions()

        const ok = await actions.quickAddToInventory(food, dialogAnswering({locationId: 1, amount: 1, unit: null}) as any, t)

        expect(ok).toBe(false)
        expect(addError).toHaveBeenCalled()
        expect(addMessage).not.toHaveBeenCalled()
        expect(actions.getDefaultLocation()).toBeNull()
    })

    it('keeps the saved location when the add fails for another reason', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: LOCATIONS})
        apiMock.apiInventoryEntryCreate.mockRejectedValue({response: {status: 500}})
        const actions = useInventoryActions()

        const ok = await actions.quickAddToInventory(food, dialogAnswering({locationId: 1, amount: 1, unit: null}) as any, t)

        expect(ok).toBe(false)
        expect(actions.getDefaultLocation()).not.toBeNull()
    })
})

describe('useInventoryActions remaining branches', () => {
    const t = (k: string) => k
    const food = {id: 42, name: 'Flour'}

    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('sends the expiry of a direct add as UTC midnight of that day', async () => {
        apiMock.apiInventoryEntryCreate.mockResolvedValue({id: 1})

        await useInventoryActions().addToInventory(food, LOCATIONS[0]!, 2, null, '2027-03-04')

        const entry = apiMock.apiInventoryEntryCreate.mock.calls[0]![0].inventoryEntry
        expect(entry.expires.toISOString()).toBe('2027-03-04T00:00:00.000Z')
    })

    it('says so and does not open the manage dialog when the locations cannot be loaded', async () => {
        const error = new Error('offline')
        apiMock.apiInventoryLocationList.mockRejectedValue(error)
        const addError = vi.spyOn(useMessageStore(), 'addError')
        const dialog = {openManage: vi.fn()}

        expect(await useInventoryActions().manageInventory(food, dialog as any, t)).toBe(false)
        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, error]])
        expect(dialog.openManage).not.toHaveBeenCalled()
    })

    it('says so and does not open the manage dialog when there are no locations', async () => {
        apiMock.apiInventoryLocationList.mockResolvedValue({results: []})
        const addError = vi.spyOn(useMessageStore(), 'addError')
        const dialog = {openManage: vi.fn()}

        expect(await useInventoryActions().manageInventory(food, dialog as any, t)).toBe(false)
        expect(addError.mock.calls).toEqual([[ErrorMessageType.CREATE_ERROR, 'NoInventoryLocations']])
        expect(dialog.openManage).not.toHaveBeenCalled()
    })

    function confirm(answer: boolean | null, selected: number[] = []) {
        return {open: vi.fn().mockResolvedValue(answer), setEntries: vi.fn(), selectedEntryIds: ref(selected)} as any
    }

    it('lists each lot with its amount, unit, location and date', async () => {
        const createdAt = new Date(2026, 2, 3, 10, 30)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [
            {id: 1, amount: 2, unit: {name: 'kg'}, inventoryLocation: {name: 'Cellar'}, createdAt},
            {id: 2, amount: 0},
            {id: 3},
        ]})
        const dialog = confirm(false)

        await useInventoryActions().removeFromInventory(food, dialog, t)

        expect(apiMock.apiInventoryEntryList).toHaveBeenCalledWith({foodId: 42, pageSize: 100})
        expect(dialog.setEntries.mock.calls).toEqual([[[
            {id: 1, text: '2 kg', subtext: `Cellar · ${createdAt.toLocaleString()}`, icon: '$pantry'},
            {id: 2, text: '0', subtext: undefined, icon: '$pantry'},
            {id: 3, text: 'Pantry', subtext: undefined, icon: '$pantry'},
        ]]])
    })

    it('shows an empty list when the lots cannot be loaded', async () => {
        apiMock.apiInventoryEntryList.mockRejectedValue(new Error('offline'))
        const dialog = confirm(false)

        await useInventoryActions().removeFromInventory(food, dialog, t)

        expect(dialog.setEntries.mock.calls).toEqual([[[]]])
    })

    it.each([false, null])('removes nothing when the confirm dialog answers %s', async (answer) => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [{id: 1}]})

        expect(await useInventoryActions().removeFromInventory(food, confirm(answer, [1]), t)).toBe(false)
        expect(apiMock.apiInventoryEntryDestroy).not.toHaveBeenCalled()
    })

    it('deletes only the selected lots, and reports a delete error when one of them fails', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [{id: 1}, {id: 2}, {id: 3}]})
        apiMock.apiInventoryEntryDestroy.mockRejectedValueOnce(new Error('boom')).mockResolvedValue({})
        const addError = vi.spyOn(useMessageStore(), 'addError')

        const removed = await useInventoryActions().removeFromInventory(food, confirm(true, [1, 3]), t)

        expect(removed).toBe(true)
        expect(apiMock.apiInventoryEntryDestroy.mock.calls).toEqual([[{id: 1}], [{id: 3}]])
        expect(addError).toHaveBeenCalledTimes(1)
        expect(addError.mock.calls[0]![0]).toBe(ErrorMessageType.DELETE_ERROR)
    })

    it('asks in a warning, selectable and loading dialog', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const dialog = confirm(false)

        await useInventoryActions().removeFromInventory(food, dialog, t)

        expect(dialog.open.mock.calls).toEqual([[{
            title: 'Confirm', message: 'RemoveFromInventoryConfirm', loading: true, selectable: true,
            confirmLabel: 'Remove', confirmColor: 'warning', confirmIcon: '$pantry',
        }]])
    })

    it('removes nothing when nothing was selected', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: [{id: 1}]})

        expect(await useInventoryActions().removeFromInventory(food, confirm(true, []), t)).toBe(false)
        expect(apiMock.apiInventoryEntryDestroy).not.toHaveBeenCalled()
    })

    it.each([[1, true], [0, false], [undefined, false]])('a count of %s means in the pantry = %s', async (count, has) => {
        apiMock.apiInventoryEntryList.mockResolvedValue({count, results: []})

        expect(await useInventoryActions().checkInventoryStatus(42)).toBe(has)
        expect(apiMock.apiInventoryEntryList).toHaveBeenCalledWith({foodId: 42, pageSize: 1})
    })

    it('answers not in the pantry when it cannot be asked', async () => {
        apiMock.apiInventoryEntryList.mockRejectedValue(new Error('offline'))

        await expect(useInventoryActions().checkInventoryStatus(42)).resolves.toBe(false)
    })

    it('reports an undo that fails, and still tells the page to reload', async () => {
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValueOnce({})
        apiMock.apiShoppingListEntryCreate.mockResolvedValue({id: 5})
        const store = useMessageStore()
        const addMessage = vi.spyOn(store, 'addMessage')
        const addError = vi.spyOn(store, 'addError')
        const onChange = vi.fn()
        await useInventoryActions().markOutToList({id: 7, food, amount: 3}, t, onChange)
        const action = addMessage.mock.calls.at(-1)![4] as unknown as {callback: () => Promise<void>}
        const error = new Error('boom')
        apiMock.apiInventoryEntryPartialUpdate.mockRejectedValueOnce(error)

        await action.callback()

        expect(addError.mock.calls).toEqual([[ErrorMessageType.DELETE_ERROR, error]])
        expect(apiMock.apiShoppingListEntryDestroy).not.toHaveBeenCalled()
        expect(onChange).toHaveBeenCalledTimes(1)
    })
})
