/**
 * useDeleteConfirm asks "delete this?" through the app's one confirmation dialog (ActionConfirmDialog), the same way everywhere:
 * the title and the button say Delete, the button is the delete colour, and the object and its kind are named.
 */
import {describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {useDeleteConfirm} from '@/composables/useDeleteConfirm'

function inComponent() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Delete: 'Delete', DeleteConfirmQuestion: 'Sure?'}}, missingWarn: false, fallbackWarn: false})
    let result!: ReturnType<typeof useDeleteConfirm>
    mount(defineComponent({setup() { result = useDeleteConfirm(); return () => h('div') }}), {global: {plugins: [i18n]}})
    return result
}

describe('useDeleteConfirm', () => {
    it('opens the confirmation as a delete, naming the object and its kind, and answers with what the user chose', async () => {
        const {confirmDialog, askDelete} = inComponent()
        const open = vi.fn().mockResolvedValue(true)
        confirmDialog.value = {open} as any

        const answer = await askDelete('Food', 'Butter')

        expect(open).toHaveBeenCalledWith({
            title: 'Delete',
            message: 'Sure?',
            entries: [{text: 'Butter', subtext: 'Food'}],
            confirmLabel: 'Delete',
            confirmColor: 'error',
            confirmIcon: '$delete',
        })
        expect(answer).toBe(true)
    })

    it('names only the kind when the object has no name', async () => {
        const {confirmDialog, askDelete} = inComponent()
        const open = vi.fn().mockResolvedValue(false)
        confirmDialog.value = {open} as any

        const answer = await askDelete('Ingredient')

        expect(open.mock.calls[0][0].entries).toEqual([{text: 'Ingredient'}])
        expect(answer).toBe(false)
    })

    it('adds what else goes with it to the question', async () => {
        const {confirmDialog, askDelete} = inComponent()
        const open = vi.fn().mockResolvedValue(true)
        confirmDialog.value = {open} as any

        await askDelete('Meal Plan', 'Soup', '2 shopping items go too.')

        expect(open.mock.calls[0][0].message).toBe('Sure? 2 shopping items go too.')
    })

    it('answers no when there is no dialog to ask with', async () => {
        const {askDelete} = inComponent()

        expect(await askDelete('Food', 'Butter')).toBe(false)
    })
})
