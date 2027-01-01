import {computed, ref, type Ref} from 'vue'

/**
 * The items of a batch dialog that does one thing to each of them: which are still ticked, and which have succeeded or failed.
 * `isSelectable` leaves out what the dialog may not act on.
 */
export function useBatchSelection<T extends {id?: number}>(isSelectable: (item: T) => boolean = () => true) {
    const items = ref([]) as Ref<T[]>
    const failedItems = ref([]) as Ref<T[]>
    const updatedItems = ref([]) as Ref<T[]>
    // unchecked items stay in the list and are left alone
    const excluded = ref<number[]>([])
    const loading = ref(false)

    const chosen = computed(() => items.value.filter(item => !excluded.value.includes(item.id!) && !updatedItems.value.includes(item) && isSelectable(item)))

    function setIncluded(item: T, included: boolean) {
        excluded.value = included ? excluded.value.filter(id => id !== item.id) : [...excluded.value, item.id!]
    }

    /** start over on a copy of the given items */
    function reset(source: T[]) {
        items.value = JSON.parse(JSON.stringify(source))
        excluded.value = []
        failedItems.value = []
        updatedItems.value = []
    }

    /**
     * Run `action` on each chosen item, one after another: requests against one tree race each other on the server.
     * `afterSuccess` runs before the next item and only for an item whose action worked.
     */
    async function runEach(action: (item: T) => Promise<unknown>, afterSuccess?: (item: T) => Promise<unknown>) {
        loading.value = true
        for (const item of [...chosen.value]) {
            failedItems.value = failedItems.value.filter(failed => failed !== item)  // tried again: the old mark goes
            try {
                await action(item)
            } catch {
                failedItems.value.push(item)
                continue
            }
            updatedItems.value.push(item)
            await afterSuccess?.(item)
        }
        loading.value = false
    }

    return {items, failedItems, updatedItems, excluded, chosen, loading, setIncluded, reset, runEach}
}
