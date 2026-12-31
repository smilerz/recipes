/**
 * Extracted from PantryBookingDialog.vue / InventoryBookingPage.vue (Phase 1 of the
 * chips-consolidation follow-up): both surfaces independently reimplemented the same single-entry
 * Add/Edit form state and save logic, unsynchronized — two of this session's own fixes (Consume
 * button, location pre-population) each had to land twice. This composable is the single source
 * of that logic; each host wires its own post-save UX via the onAdded/onEdited/onNoChange options.
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {ref} from 'vue'
import {flushPromises} from '@vue/test-utils'
import {apiMock, resetApiMock} from '../api-mock'

vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: vi.fn(), replace: vi.fn()}),
}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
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

const {addMessageMock, addErrorMock, addPreparedMessageMock} = vi.hoisted(() => ({
    addMessageMock: vi.fn(), addErrorMock: vi.fn(), addPreparedMessageMock: vi.fn(),
}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addMessage: addMessageMock, addError: addErrorMock, addPreparedMessage: addPreparedMessageMock}),
}))

import {useInventoryEntryForm} from '@/composables/useInventoryEntryForm'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {ErrorMessageType} from '@/stores/MessageStore'

const t = (k: string) => k
const SAVED_LOCATION = {id: 5, name: 'Fridge', household: {id: 1, name: 'Home'}}

describe('useInventoryEntryForm', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        addMessageMock.mockClear()
        addErrorMock.mockClear()
        addPreparedMessageMock.mockClear()
    })

    it('starts with the established defaults (amount 1, empty subLocation/code)', () => {
        const form = useInventoryEntryForm(t)
        expect(form.amount.value).toBe(1)
        expect(form.subLocation.value).toBe('')
        expect(form.code.value).toBe('')
        expect(form.food.value).toBeNull()
        expect(form.inventoryLocation.value).toBeNull()
    })

    it('pre-fills inventoryLocation from the saved device default on a fresh form', () => {
        useUserPreferenceStore().deviceSettings.food_defaultInventoryLocation = SAVED_LOCATION
        const form = useInventoryEntryForm(t)
        expect(form.inventoryLocation.value).toEqual(SAVED_LOCATION)
    })

    it('resetForm() restores the saved device default instead of blank', () => {
        useUserPreferenceStore().deviceSettings.food_defaultInventoryLocation = SAVED_LOCATION
        const form = useInventoryEntryForm(t)
        form.inventoryLocation.value = {id: 99, name: 'Garage', household: {id: 1, name: 'Home'}} as any

        form.resetForm()

        expect(form.inventoryLocation.value).toEqual(SAVED_LOCATION)
    })

    it('resetForm(food, false) preserves the current location instead of restoring the default', () => {
        useUserPreferenceStore().deviceSettings.food_defaultInventoryLocation = SAVED_LOCATION
        const form = useInventoryEntryForm(t)
        const kept = {id: 99, name: 'Garage', household: {id: 1, name: 'Home'}} as any
        form.inventoryLocation.value = kept

        form.resetForm(true, false)

        expect(form.inventoryLocation.value).toEqual(kept)
    })

    it('addInventory() saves the created entry\'s location as the new device default', async () => {
        const created = {
            id: 9, food: {id: 1, name: 'Rice'}, amount: 2,
            inventoryLocation: {id: 7, name: 'Freezer', household: {id: 1, name: 'Home'}},
        }
        apiMock.apiInventoryEntryCreate.mockResolvedValue(created)
        const form = useInventoryEntryForm(t)

        form.food.value = {id: 1, name: 'Rice'} as any
        await form.addInventory()

        expect(useUserPreferenceStore().deviceSettings.food_defaultInventoryLocation).toEqual({
            id: 7, name: 'Freezer', household: {id: 1, name: 'Home'},
        })
    })

    it('addInventory() creates the entry and calls onAdded with the result', async () => {
        const created = {id: 9, food: {id: 1, name: 'Rice'}, amount: 2}
        apiMock.apiInventoryEntryCreate.mockResolvedValue(created)
        const onAdded = vi.fn()
        const form = useInventoryEntryForm(t, {onAdded})

        form.food.value = {id: 1, name: 'Rice'} as any
        form.amount.value = 2
        await form.addInventory()

        expect(apiMock.apiInventoryEntryCreate).toHaveBeenCalledWith(
            expect.objectContaining({inventoryEntry: expect.objectContaining({food: {id: 1, name: 'Rice'}, amount: 2})}),
        )
        expect(onAdded).toHaveBeenCalledWith(created)
        expect(addPreparedMessageMock).toHaveBeenCalled()
    })

    it('addInventory() surfaces an error and does not call onAdded on failure', async () => {
        apiMock.apiInventoryEntryCreate.mockRejectedValue(new Error('boom'))
        const onAdded = vi.fn()
        const form = useInventoryEntryForm(t, {onAdded})

        await form.addInventory()

        expect(onAdded).not.toHaveBeenCalled()
        expect(addErrorMock).toHaveBeenCalled()
    })

    it('editInventory() sends only the changed fields, never a full PUT', async () => {
        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: new Date('2027-01-01'), subLocation: '',
        }
        const onEdited = vi.fn()
        const form = useInventoryEntryForm(t, {onEdited})
        form.inventoryEntry.value = entry as any
        form.inventoryEntrySelected()

        form.amount.value = 5
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry, amount: 5})
        await form.editInventory()

        expect(apiMock.apiInventoryEntryUpdate).not.toHaveBeenCalled()
        expect(apiMock.apiInventoryEntryPartialUpdate).toHaveBeenCalledTimes(1)
        const [call] = apiMock.apiInventoryEntryPartialUpdate.mock.calls
        expect(call[0].id).toBe(7)
        expect(call[0].patchedInventoryEntry).toEqual({amount: 5})
        expect(onEdited).toHaveBeenCalled()
    })

    describe('editing the expiry date', () => {
        const entry = () => ({
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: new Date('2027-01-01'), subLocation: '',
        })

        it('loads the entry\'s own expiry as the same calendar day', () => {
            const form = useInventoryEntryForm(t, {})
            form.inventoryEntry.value = entry() as any
            form.inventoryEntrySelected()

            const d = form.expires.value!
            expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2027, 0, 1])
        })

        it('sends only the new expires when only the date was changed', async () => {
            const form = useInventoryEntryForm(t, {})
            form.inventoryEntry.value = entry() as any
            form.inventoryEntrySelected()

            form.expires.value = new Date(2027, 5, 15)
            apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry(), expires: new Date('2027-06-15')})
            await form.editInventory()

            const patch = apiMock.apiInventoryEntryPartialUpdate.mock.calls[0][0].patchedInventoryEntry
            expect(Object.keys(patch)).toEqual(['expires'])
            expect([patch.expires.getFullYear(), patch.expires.getMonth(), patch.expires.getDate()]).toEqual([2027, 5, 15])
        })

        it('never wipes a lot\'s expiry when the form has not loaded that entry', async () => {
            const form = useInventoryEntryForm(t, {})
            form.inventoryEntry.value = entry() as any
            form.amount.value = 9
            apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry(), amount: 9})
            await form.editInventory()

            expect(apiMock.apiInventoryEntryPartialUpdate.mock.calls[0][0].patchedInventoryEntry).not.toHaveProperty('expires')
        })

        it('sends null when the date was cleared', async () => {
            const form = useInventoryEntryForm(t, {})
            form.inventoryEntry.value = entry() as any
            form.inventoryEntrySelected()

            form.expires.value = undefined
            apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry(), expires: null})
            await form.editInventory()

            expect(apiMock.apiInventoryEntryPartialUpdate.mock.calls[0][0].patchedInventoryEntry).toEqual({expires: null})
        })

        it('does not announce an "expiry updated" notice for a date the user set themselves', async () => {
            const form = useInventoryEntryForm(t, {})
            form.inventoryEntry.value = entry() as any
            form.inventoryEntrySelected()

            form.expires.value = new Date(2027, 5, 15)
            apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry(), expires: new Date('2027-06-15')})
            await form.editInventory()

            expect(addMessageMock).not.toHaveBeenCalled()
        })
    })

    it('editInventory() calls onNoChange and makes no API call when nothing changed', async () => {
        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: new Date('2027-01-01'), subLocation: '',
        }
        const onNoChange = vi.fn()
        const form = useInventoryEntryForm(t, {onNoChange})
        form.inventoryEntry.value = entry as any
        form.inventoryEntrySelected()

        await form.editInventory()

        expect(apiMock.apiInventoryEntryPartialUpdate).not.toHaveBeenCalled()
        expect(onNoChange).toHaveBeenCalled()
    })

    // onSettled must mirror the pre-composable behavior precisely: addInventory always attempts
    // the API call, so it always fires; editInventory's zero-diff no-op never made an API call at
    // all originally, so onSettled must NOT fire there — only onNoChange should.
    it('onSettled fires after addInventory always, but after editInventory only when a call was made', async () => {
        const onSettled = vi.fn()
        apiMock.apiInventoryEntryCreate.mockResolvedValue({id: 1})
        const addForm = useInventoryEntryForm(t, {onSettled})
        await addForm.addInventory()
        expect(onSettled).toHaveBeenCalledTimes(1)

        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: new Date('2027-01-01'), subLocation: '',
        }
        const editForm = useInventoryEntryForm(t, {onSettled})
        editForm.inventoryEntry.value = entry as any
        editForm.inventoryEntrySelected()
        await editForm.editInventory()  // no fields changed — no API call attempted
        expect(onSettled).toHaveBeenCalledTimes(1)  // unchanged — still just the add above

        editForm.amount.value = 9
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry, amount: 9})
        await editForm.editInventory()
        expect(onSettled).toHaveBeenCalledTimes(2)
    })

    it('inventoryEntrySelected() pre-populates location/subLocation with the entry\'s own current values', () => {
        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: new Date('2027-01-01'), subLocation: 'Top Shelf',
        }
        const form = useInventoryEntryForm(t)
        form.inventoryEntry.value = entry as any
        form.inventoryEntrySelected()

        expect(form.inventoryLocation.value).toEqual(entry.inventoryLocation)
        expect(form.subLocation.value).toBe('Top Shelf')
        expect(form.amount.value).toBe(2)
        expect(form.entryOriginalAmount.value).toBe(2)
        expect(form.amountChanged.value).toBe(false)
    })

    it('resetForm() clears the form back to defaults', () => {
        const form = useInventoryEntryForm(t)
        form.food.value = {id: 1, name: 'Rice'} as any
        form.inventoryLocation.value = {id: 1, name: 'Pantry'} as any
        form.amount.value = 9
        form.subLocation.value = 'Shelf'

        form.resetForm()

        expect(form.food.value).toBeNull()
        expect(form.inventoryLocation.value).toBeNull()
        expect(form.amount.value).toBe(1)
        expect(form.subLocation.value).toBe('')
    })

    it('resetForm(false, false) preserves food and location, per the caller\'s choice', () => {
        const form = useInventoryEntryForm(t)
        form.food.value = {id: 1, name: 'Rice'} as any
        form.inventoryLocation.value = {id: 1, name: 'Pantry'} as any
        form.amount.value = 9

        form.resetForm(false, false)

        expect(form.food.value).toEqual({id: 1, name: 'Rice'})
        expect(form.inventoryLocation.value).toEqual({id: 1, name: 'Pantry'})
        expect(form.amount.value).toBe(1)
    })

    // Post-Add confirm/copy step, extracted from PantryBookingDialog.vue (previously duplicated
    // separately, in a 3-preset-button shape, in InventoryBookingPage.vue).
    it('addInventory() sets bookingConfirmEntry to the created entry', async () => {
        const created = {id: 9, food: {id: 1, name: 'Rice'}, amount: 2}
        apiMock.apiInventoryEntryCreate.mockResolvedValue(created)
        const form = useInventoryEntryForm(t)

        expect(form.bookingConfirmEntry.value).toBeNull()
        await form.addInventory()

        expect(form.bookingConfirmEntry.value).toEqual(created)
    })

    it('copyOptions lists every copyable field', () => {
        const form = useInventoryEntryForm(t)
        const values = form.copyOptions.map((o: any) => o.value)
        expect(values).toEqual(['food', 'inventoryLocation', 'amount', 'unit', 'expires', 'subLocation'])
        expect(form.copyOptions.map((o: any) => o.title)).toEqual(['Food', 'InventoryLocation', 'Amount', 'Unit', 'Expires', 'SubLocation'])
    })

    it('selectedCopyOptions defaults to every field selected', () => {
        const form = useInventoryEntryForm(t)
        expect(form.selectedCopyOptions.value).toEqual(['food', 'inventoryLocation', 'amount', 'unit', 'expires', 'subLocation'])

        // and with that selection every field of the last entry is copied
        const last = {
            id: 9, food: {id: 1, name: 'Rice'}, inventoryLocation: {id: 2, name: 'Freezer', isFreezer: true},
            amount: 3, unit: {id: 4, name: 'kg'}, expires: new Date('2027-01-01'), subLocation: 'Top Shelf',
        }
        form.bookingConfirmEntry.value = last as any
        form.copyConfirmEntry()
        expect({
            food: form.food.value, inventoryLocation: form.inventoryLocation.value, amount: form.amount.value,
            unit: form.unit.value, expires: form.expires.value, subLocation: form.subLocation.value,
        }).toEqual({
            food: last.food, inventoryLocation: last.inventoryLocation, amount: 3, unit: last.unit, expires: new Date(2027, 0, 1, 12), subLocation: 'Top Shelf',
        })
    })

    it('copyConfirmEntry() resets the form, then copies only the selected fields from bookingConfirmEntry, and calls onCopied', async () => {
        const created = {
            id: 9, food: {id: 1, name: 'Rice'}, inventoryLocation: {id: 2, name: 'Freezer', isFreezer: true},
            amount: 3, unit: {id: 1, name: 'g'}, expires: new Date('2027-01-01'), subLocation: 'Top Shelf',
        }
        apiMock.apiInventoryEntryCreate.mockResolvedValue(created)
        const onCopied = vi.fn()
        const form = useInventoryEntryForm(t, {onCopied})
        await form.addInventory()

        form.selectedCopyOptions.value = ['food', 'amount']
        form.copyConfirmEntry()

        expect(form.food.value).toEqual(created.food)
        expect(form.amount.value).toBe(3)
        expect(form.inventoryLocation.value).toBeNull()
        expect(form.unit.value).toBeNull()
        expect(form.expires.value).toBeUndefined()
        expect(form.subLocation.value).toBe('')
        expect(onCopied).toHaveBeenCalled()
    })

    it('copyConfirmEntry() does nothing when bookingConfirmEntry is not set', () => {
        const form = useInventoryEntryForm(t)
        form.food.value = {id: 1, name: 'Rice'} as any

        form.copyConfirmEntry()

        // resetForm() still runs (it's unconditional), only the copy step is skipped
        expect(form.food.value).toBeNull()
    })

    describe('loadCommonUnits()', () => {
        const unit = (id: number) => ({id, name: `u${id}`})
        const lots = (id: number, count: number) => Array.from({length: count}, () => ({unit: unit(id)}))

        it('offers the five units used by the most lots of the inventory, the most used first', async () => {
            apiMock.apiInventoryEntryList.mockResolvedValue({results: [
                ...lots(1, 2), ...lots(2, 6), ...lots(3, 1), ...lots(4, 4), {unit: null}, ...lots(5, 3), ...lots(6, 5),
            ]})
            const form = useInventoryEntryForm(t)

            form.loadCommonUnits()
            await flushPromises()

            expect(apiMock.apiInventoryEntryList).toHaveBeenCalledWith({pageSize: 100})
            expect(form.commonUnits.value).toEqual([unit(2), unit(6), unit(4), unit(5), unit(1)])
        })

        it('reports a failed load', async () => {
            const error = new Error('offline')
            apiMock.apiInventoryEntryList.mockRejectedValue(error)
            const form = useInventoryEntryForm(t)

            form.loadCommonUnits()
            await flushPromises()

            expect(addErrorMock).toHaveBeenCalledTimes(1)
            expect(addErrorMock).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, error)
            expect(form.commonUnits.value).toEqual([])
        })
    })

    describe('editInventory() of the unit and the place', () => {
        const lot = () => ({
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: new Date('2027-01-01'), subLocation: 'Top',
        })

        function selected(options = {}) {
            const form = useInventoryEntryForm(t, options)
            form.inventoryEntry.value = lot() as any
            form.inventoryEntrySelected()
            apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue(lot())
            return form
        }
        const sent = () => apiMock.apiInventoryEntryPartialUpdate.mock.calls.map(c => c[0].patchedInventoryEntry)

        it.each([
            ['another unit', 'unit', {id: 2, name: 'kg'}, {unit: {id: 2, name: 'kg'}}],
            ['no unit', 'unit', undefined, {unit: null}],
            ['another location', 'inventoryLocation', {id: 3, name: 'Freezer'}, {inventoryLocation: {id: 3, name: 'Freezer'}}],
            ['another place in it', 'subLocation', 'Bottom', {subLocation: 'Bottom'}],
            ['an emptied place in it', 'subLocation', '', {subLocation: ''}],
        ])('sends only %s', async (_name, field, value, patch) => {
            const form = selected()
            ;(form as any)[field].value = value

            await form.editInventory()

            expect(sent()).toEqual([patch])
        })

        it('is loading while it saves, and after a failure reports it without calling onEdited', async () => {
            const onEdited = vi.fn()
            const onSettled = vi.fn()
            const form = selected({onEdited, onSettled})
            let fail: (error: Error) => void = () => {}
            apiMock.apiInventoryEntryPartialUpdate.mockReturnValue(new Promise((_resolve, reject) => fail = reject))
            form.amount.value = 5
            const error = new Error('no')

            const saving = form.editInventory()
            expect(form.formLoading.value).toBe(true)
            fail(error)
            await saving

            expect(form.formLoading.value).toBe(false)
            expect(addErrorMock).toHaveBeenCalledTimes(1)
            expect(addErrorMock).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, error)
            expect(addPreparedMessageMock).not.toHaveBeenCalled()
            expect(onEdited).not.toHaveBeenCalled()
            expect(onSettled).toHaveBeenCalledTimes(1)
        })
    })
})

describe('useInventoryEntryForm the day sent for a new entry, far from UTC', () => {
    const zone = process.env.TZ
    afterEach(() => {
        if (zone === undefined) delete process.env.TZ
        else process.env.TZ = zone
    })
    // UTC+14, UTC+13, UTC-12, UTC and one ordinary zone on each side
    const zones = ['Pacific/Kiritimati', 'Pacific/Tongatapu', 'Etc/GMT+12', 'UTC', 'Asia/Tokyo', 'America/Chicago']
    // the client writes a date as the first ten characters of toISOString()
    const sent = (d: Date) => d.toISOString().substring(0, 10)

    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it.each(zones)('is the picked day in %s', async z => {
        process.env.TZ = z
        apiMock.apiInventoryEntryCreate.mockResolvedValue({id: 1})
        const form = useInventoryEntryForm((key: string) => key)
        form.expires.value = new Date(2027, 2, 9)

        await form.addInventory()

        expect(sent(apiMock.apiInventoryEntryCreate.mock.calls[0][0].inventoryEntry.expires)).toBe('2027-03-09')
    })

    it.each(zones)('is the day of the lot it was copied from in %s', async z => {
        process.env.TZ = z
        apiMock.apiInventoryEntryCreate.mockResolvedValue({id: 1})
        const form = useInventoryEntryForm((key: string) => key)
        // as the API delivers a date: UTC midnight
        form.bookingConfirmEntry.value = {id: 9, expires: new Date('2027-03-09')} as any

        form.copyConfirmEntry()

        const shown = form.expires.value!
        expect([shown.getFullYear(), shown.getMonth(), shown.getDate()]).toEqual([2027, 2, 9])

        await form.addInventory()

        expect(sent(apiMock.apiInventoryEntryCreate.mock.calls[0][0].inventoryEntry.expires)).toBe('2027-03-09')
    })
})
