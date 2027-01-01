import {ApiApi, type InventoryEntry, type InventoryLocation, type PatchedInventoryEntry} from '@/openapi'
import {api} from '@/api/client'
import {pickedDayToApiDate} from '@/utils/pantry_utils'
import {useShoppingActions} from '@/composables/useShoppingActions'
import {settleAll} from '@/utils/utils'

/**
 * Batch actions over a selection of pantry lots. There is no batch endpoint for lots, so each lot
 * is patched on its own (a partial update, never a full PUT) — a location move therefore still
 * gets its per-lot history row and freezer/thaw expiry recompute server-side.
 */
export function usePantryBatchActions() {
    /** Add each distinct food among the lots to the shopping list, skipping foods already on it. */
    async function addFoodsToShopping(lots: InventoryEntry[]): Promise<{added: number, alreadyListed: number, failed: number}> {
        const foods = [...new Map(lots.map(l => [l.food.id!, l.food])).values()]
        const {addToShoppingIfNotListed} = useShoppingActions()
        let added = 0
        let alreadyListed = 0
        const {failed} = await settleAll(foods, async food => {
            if (await addToShoppingIfNotListed({id: food.id!, name: food.name})) added++
            else alreadyListed++
        })
        return {added, alreadyListed, failed}
    }

    /** Save a change to a lot and put the answer into the listed lot: a large pantry takes seconds to reload. */
    async function save(api: ApiApi, lot: InventoryEntry, patch: PatchedInventoryEntry) {
        Object.assign(lot, await api.apiInventoryEntryPartialUpdate({id: lot.id!, patchedInventoryEntry: patch}))
    }

    /** Move every selected lot that is not already at the location. */
    async function moveLots(lots: InventoryEntry[], location: InventoryLocation): Promise<{updated: number, failed: number}> {
        const client = api()
        const toMove = lots.filter(l => l.inventoryLocation.id !== location.id)
        const {ok, failed} = await settleAll(toMove, lot =>
            save(client, lot, {inventoryLocation: location}))
        return {updated: ok, failed}
    }

    /** Set (or, with null, clear) the expiry of every selected lot. The day is sent like the Add/Edit forms send it. */
    async function setLotsExpiry(lots: InventoryEntry[], date: Date | null): Promise<{updated: number, failed: number}> {
        const client = api()
        const expires = date ? pickedDayToApiDate(date) : null
        const {ok, failed} = await settleAll(lots, lot =>
            save(client, lot, {expires}))
        return {updated: ok, failed}
    }

    async function deleteLots(lots: InventoryEntry[]): Promise<{deleted: number, failed: number}> {
        const client = api()
        const {ok, failed} = await settleAll(lots, lot => client.apiInventoryEntryDestroy({id: lot.id!}))
        return {deleted: ok, failed}
    }

    return {addFoodsToShopping, moveLots, setLotsExpiry, deleteLots}
}
