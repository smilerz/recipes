import {describe, it, expect} from 'vitest'
import {nextTick} from 'vue'
import {mount} from '@vue/test-utils'
import {createTestRouter} from '@/__tests__/testRouter'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'
import {makeFood} from '@/__tests__/factories'
import BatchDeleteDialog from '@/components/dialogs/BatchDeleteDialog.vue'

function mountDialog(items = [makeFood({name: 'Milk'}), makeFood({name: 'Eggs'})]) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(BatchDeleteDialog, {
        props: {model: 'Food', items},
        global: {plugins: [i18n]},
    })
}

// Regression coverage (not test-first): what the open dialog shows for the items being deleted, locked in when the dialog moved onto DialogShell.
describe('BatchDeleteDialog, open', () => {
    function mountOpen(items = [makeFood({name: 'Milk', id: 1}), makeFood({name: 'Eggs', id: 2})]) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Cancel: 'Cancel', Delete_All: 'Delete all', More: 'More'}}, missingWarn: false, fallbackWarn: false})
        const router = createTestRouter([{path: '/ingredient-editor', name: 'IngredientEditorPage', component: {template: '<div/>'}}])
        const wrapper = mount(BatchDeleteDialog, {
            props: {model: 'Food', items, modelValue: true},
            global: {plugins: [i18n, router], stubs: {VDialog: {inheritAttrs: false, template: '<div class="dialog-stub"><slot /></div>'}}},
        })
        const vm = wrapper.vm as any
        vm.itemsToDelete = items
        return {wrapper, vm, items}
    }

    it('lists each item to delete, with Cancel and Delete all in the footer', async () => {
        const {wrapper} = mountOpen()
        await nextTick()
        const rows = wrapper.findAll('.v-list-item')
        expect(rows).toHaveLength(2)
        expect(rows[0].text()).toContain('Milk')
        expect(rows[1].text()).toContain('Eggs')
        const footer = wrapper.get('.chrome-bar--bottom').text()
        expect(footer).toContain('Cancel')
        expect(footer).toContain('Delete all')
    })

    it('marks a deleted item with a check and a failed one with a cross, and links the failed food to the ingredient editor', async () => {
        const {wrapper, vm, items} = mountOpen()
        vm.updatedItems = [items[0]]
        vm.failedItems = [items[1]]
        await nextTick()
        const [deleted, failed] = wrapper.findAll('.v-list-item')
        expect(deleted.find('.fa-check').exists()).toBe(true)
        expect(failed.find('.fa-xmark').exists()).toBe(true)
        expect(failed.find('a').attributes('href')).toContain('food_id=2')
        expect(deleted.find('a').exists()).toBe(false)
    })

    it('shows a spinner on an item while the deletion is running', async () => {
        const {wrapper, vm} = mountOpen()
        vm.loading = true
        await nextTick()
        expect(wrapper.findAll('.v-list-item')[0].find('.fa-spin').exists()).toBe(true)
    })
})

describe('BatchDeleteDialog', () => {
    // The card subtitle read props.source, a prop that was never declared (the real prop is
    // `items`) - so it always rendered blank. Build it from the actual `items` prop instead.
    it('builds the subtitle from the items prop, comma-joining each item label', () => {
        const wrapper = mountDialog()
        const itemNames: string = (wrapper.vm as any).itemNames
        expect(itemNames).toContain('Milk')
        expect(itemNames).toContain('Eggs')
        expect(itemNames).toContain(',')
    })
})
