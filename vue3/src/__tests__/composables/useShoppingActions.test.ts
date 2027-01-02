// @vitest-environment node
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {ref} from 'vue'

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

import {useShoppingActions} from '@/composables/useShoppingActions'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'

describe('checkShoppingStatus', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('SH-02: passes checked=false so recently-completed entries are excluded', async () => {
        // Bug: without checked=false the endpoint returns unchecked AND recently-checked entries
        // (within shopping_recent_days window), making items look "on the shopping list" even
        // after being checked off.
        apiMock.apiShoppingListEntryList.mockResolvedValue({count: 0, results: []})
        const {checkShoppingStatus} = useShoppingActions()
        await checkShoppingStatus(42)
        expect(apiMock.apiShoppingListEntryList).toHaveBeenLastCalledWith({food: 42, checked: false, pageSize: 1})
        expect(apiMock.apiShoppingListEntryList).toHaveBeenCalledWith(
            expect.objectContaining({checked: false})
        )
    })
})


describe('addToShoppingIfNotListed', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('adds the food and reports true when it is not on the shopping list yet', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({count: 0, results: []})
        apiMock.apiShoppingListEntryCreate.mockResolvedValue({})
        const {addToShoppingIfNotListed} = useShoppingActions()

        expect(await addToShoppingIfNotListed({id: 5, name: 'Flour'})).toBe(true)
        expect(apiMock.apiShoppingListEntryCreate).toHaveBeenCalledTimes(1)
    })

    it('does not add a duplicate and reports false when the food is already on the list', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({count: 1, results: [{}]})
        const {addToShoppingIfNotListed} = useShoppingActions()

        expect(await addToShoppingIfNotListed({id: 5, name: 'Flour'})).toBe(false)
        expect(apiMock.apiShoppingListEntryCreate).not.toHaveBeenCalled()
    })
})

describe('checkShoppingStatus answer', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it.each([[2, true], [1, true], [0, false], [undefined, false]])('a count of %s means listed = %s', async (count, listed) => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({count, results: []})

        expect(await useShoppingActions().checkShoppingStatus(42)).toBe(listed)
    })

    it('answers not listed when the list cannot be asked', async () => {
        apiMock.apiShoppingListEntryList.mockRejectedValue(new Error('offline'))

        await expect(useShoppingActions().checkShoppingStatus(42)).resolves.toBe(false)
    })
})

describe('addToShopping', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiShoppingListEntryCreate.mockResolvedValue({})
    })

    it('adds one of the food without a unit unless told otherwise', async () => {
        expect(await useShoppingActions().addToShopping({id: 5, name: 'Flour'})).toBe(true)

        expect(apiMock.apiShoppingListEntryCreate.mock.calls).toEqual([[{shoppingListEntry: {food: {id: 5, name: 'Flour'}, amount: 1, unit: undefined}}]])
    })

    it('passes the amount and unit it is given, and sends no null unit', async () => {
        const unit = {id: 3, name: 'kg'} as any
        const {addToShopping} = useShoppingActions()

        await addToShopping({id: 5, name: 'Flour'}, 2, unit)
        await addToShopping({id: 6, name: 'Salt'}, 4, null)

        expect(apiMock.apiShoppingListEntryCreate.mock.calls.map(c => c[0].shoppingListEntry)).toEqual([
            {food: {id: 5, name: 'Flour'}, amount: 2, unit},
            {food: {id: 6, name: 'Salt'}, amount: 4, unit: undefined},
        ])
        expect(apiMock.apiShoppingListEntryCreate.mock.calls[1][0].shoppingListEntry.unit).toBeUndefined()
    })
})

describe('removeFromShopping', () => {
    const t = (k: string, params?: any) => (params ? `${k}:${params.name}` : k)

    function dialog(confirmed: boolean | null, selected: number[] = []) {
        return {open: vi.fn().mockResolvedValue(confirmed), setEntries: vi.fn(), selectedEntryIds: ref(selected)} as any
    }

    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiShoppingListEntryDestroy.mockResolvedValue({})
    })

    it('asks about the food and lists only its entries that are not checked off', async () => {
        const createdAt = new Date(2026, 2, 3, 10, 30)
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [
            {id: 1, amount: 2, unit: {name: 'kg'}, listRecipeData: {recipeData: {name: 'Bread'}}, createdBy: {displayName: 'Ann', username: 'ann1'}, createdAt},
            {id: 2, checked: true, amount: 5},
            {id: 3, amount: 0, createdBy: {username: 'bob'}},
            {id: 4},
        ]})
        const confirm = dialog(false)

        await useShoppingActions().removeFromShopping({id: 42, name: 'Flour'}, confirm, t)

        expect(confirm.open).toHaveBeenCalledWith(expect.objectContaining({message: 'RemoveFromShoppingConfirm:Flour', loading: true, selectable: true}))
        expect(apiMock.apiShoppingListEntryList).toHaveBeenCalledWith({food: 42, pageSize: 100})
        expect(confirm.setEntries.mock.calls).toEqual([[[
            {id: 1, text: '2 kg', subtext: ['Bread', 'Ann', createdAt.toLocaleString()].join(' · '), icon: 'fa-solid fa-cart-shopping'},
            {id: 3, text: '0', subtext: 'bob', icon: 'fa-solid fa-cart-shopping'},
            {id: 4, text: 'Shopping', subtext: undefined,icon: 'fa-solid fa-cart-shopping'},
        ]]])
    })

    it('deletes the selected entries and no others once confirmed', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [{id: 1}, {id: 2}, {id: 3}]})
        const addError = vi.spyOn(useMessageStore(), 'addError')

        const removed = await useShoppingActions().removeFromShopping({id: 42, name: 'Flour'}, dialog(true, [1, 3]), t)

        expect(removed).toBe(true)
        expect(apiMock.apiShoppingListEntryDestroy.mock.calls).toEqual([[{id: 1}], [{id: 3}]])
        expect(addError).not.toHaveBeenCalled()
    })

    it.each([false, null])('deletes nothing when the dialog answers %s', async (answer) => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [{id: 1}]})

        expect(await useShoppingActions().removeFromShopping({id: 42, name: 'Flour'}, dialog(answer, [1]), t)).toBe(false)
        expect(apiMock.apiShoppingListEntryDestroy).not.toHaveBeenCalled()
    })

    it('shows an empty list when the entries cannot be loaded', async () => {
        apiMock.apiShoppingListEntryList.mockRejectedValue(new Error('offline'))
        const confirm = dialog(false)

        await useShoppingActions().removeFromShopping({id: 42, name: 'Flour'}, confirm, t)

        expect(confirm.setEntries.mock.calls).toEqual([[[]]])
    })

    it('tries every selected entry and reports one delete error when some fail', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [{id: 1}, {id: 2}]})
        apiMock.apiShoppingListEntryDestroy.mockRejectedValueOnce(new Error('boom'))
        const addError = vi.spyOn(useMessageStore(), 'addError')

        await useShoppingActions().removeFromShopping({id: 42, name: 'Flour'}, dialog(true, [1, 2]), t)

        expect(apiMock.apiShoppingListEntryDestroy).toHaveBeenCalledTimes(2)
        expect(addError).toHaveBeenCalledTimes(1)
        expect(addError.mock.calls[0]![0]).toBe(ErrorMessageType.DELETE_ERROR)
    })

    it('asks in a warning, selectable and loading dialog, and counts a partly failed removal as removed', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [{id: 1}, {id: 2}]})
        apiMock.apiShoppingListEntryDestroy.mockRejectedValueOnce(new Error('boom'))
        const confirm = dialog(true, [1, 2])

        expect(await useShoppingActions().removeFromShopping({id: 42, name: 'Flour'}, confirm, t)).toBe(true)

        expect(confirm.open.mock.calls).toEqual([[{
            title: 'Confirm', message: 'RemoveFromShoppingConfirm:Flour', loading: true, selectable: true,
            confirmLabel: 'Remove', confirmColor: 'warning', confirmIcon: 'fa-solid fa-cart-shopping',
        }]])
    })

    it('does not count a removal as done when every delete failed', async () => {
        apiMock.apiShoppingListEntryList.mockResolvedValue({results: [{id: 1}, {id: 2}]})
        apiMock.apiShoppingListEntryDestroy.mockRejectedValue(new Error('offline'))
        vi.spyOn(useMessageStore(), 'addError').mockImplementation(() => {})

        expect(await useShoppingActions().removeFromShopping({id: 42, name: 'Flour'}, dialog(true, [1, 2]), t)).toBe(false)
    })
})
