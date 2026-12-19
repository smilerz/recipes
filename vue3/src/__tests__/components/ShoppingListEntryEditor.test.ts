/**
 * The shopping list entry editor's amount is the shared number field: − / + in it, ÷ at its left and × at its right.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {ref} from 'vue'

const editingObj = ref<any>({amount: 4})
vi.mock('@/composables/useModelEditorFunctions', () => ({
    useModelEditorFunctions: () => ({
        initialize: vi.fn(), setupState: vi.fn(), deleteObject: vi.fn(), saveObject: vi.fn(), isUpdate: () => true, editingObjName: () => 'Entry',
        loading: ref(false), editingObj, editingObjChanged: ref(false), modelClass: {},
    }),
}))

import ShoppingListEntryEditor from '@/components/model_editors/ShoppingListEntryEditor.vue'
import ScalableNumberInput from '@/components/inputs/ScalableNumberInput.vue'

describe('ShoppingListEntryEditor', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    afterEach(() => wrapper?.unmount())

    function mountEditor() {
        editingObj.value = {amount: 4}
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Halve: 'Halve', Double: 'Double'}}, missingWarn: false, fallbackWarn: false})
        wrapper = mount(ShoppingListEntryEditor, {
            attachTo: document.body,
            global: {plugins: [i18n], stubs: {ModelEditorBase: {template: '<div><slot /></div>'}, ModelSelect: true}},
        })
        return wrapper
    }

    it('edits the amount with the shared number field', () => {
        const w = mountEditor()

        expect(w.findComponent(ScalableNumberInput).exists()).toBe(true)
        expect(w.findAll('.fa-divide')).toHaveLength(1)
        expect(w.findAll('.fa-times')).toHaveLength(1)
    })

    it('doubling and halving change the amount being edited', async () => {
        const w = mountEditor()

        await w.find('[data-test="scale-double"]').trigger('click')
        expect(editingObj.value.amount).toBe(8)

        await w.find('[data-test="scale-halve"]').trigger('click')
        expect(editingObj.value.amount).toBe(4)
    })
})
