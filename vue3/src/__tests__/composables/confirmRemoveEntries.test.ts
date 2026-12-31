import {beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {ref} from 'vue'
import {confirmRemoveEntries} from '@/composables/confirmRemoveEntries'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'

vi.mock('vue-i18n', () => ({useI18n: () => ({t: (key: string) => key})}))

const t = (key: string) => key
const dialog = (answer: boolean | null, selected: number[]) => ({open: vi.fn().mockResolvedValue(answer), setEntries: vi.fn(), selectedEntryIds: ref(selected)}) as any
const entries = [{id: 1, text: 'one'}, {id: 2, text: 'two'}]

describe('confirmRemoveEntries', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('deletes what was selected and says how much of it failed', async () => {
        const addError = vi.spyOn(useMessageStore(), 'addError')
        const destroy = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValue({})
        const confirm = dialog(true, [1, 2])

        const result = await confirmRemoveEntries(confirm, t, {message: 'Remove?', icon: '$pantry', load: async () => entries, destroy})

        expect(result).toEqual({selected: 2, failed: 1})
        expect(confirm.setEntries.mock.calls).toEqual([[entries]])
        expect(destroy.mock.calls).toEqual([[1], [2]])
        expect(addError.mock.calls).toEqual([[ErrorMessageType.DELETE_ERROR, new Error('Failed to remove 1 entries')]])
    })

    it('deletes nothing and answers null when not confirmed', async () => {
        const destroy = vi.fn()

        expect(await confirmRemoveEntries(dialog(false, [1]), t, {message: 'Remove?', icon: '$pantry', load: async () => entries, destroy})).toBeNull()
        expect(destroy).not.toHaveBeenCalled()
    })
})
