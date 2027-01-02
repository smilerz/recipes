import {describe, it, expect, vi} from 'vitest'
import {ApiApi} from '@/openapi'
import {nextTick} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createTestRouter} from '@/__tests__/testRouter'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'
import {makeFood} from '@/__tests__/factories'
import BatchDeleteDialog from '@/components/dialogs/BatchDeleteDialog.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

// the store itself needs an app around it; here only what it is told matters
const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError, addPreparedMessage: vi.fn(), addMessage: vi.fn()})}))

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

    it('leaves an unchecked item alone, and cannot delete when nothing is checked', async () => {
        const destroy = vi.spyOn(ApiApi.prototype, 'apiFoodDestroy').mockResolvedValue(undefined as any)
        const {wrapper, vm} = mountOpen()
        await nextTick()
        const boxes = () => wrapper.findAll('.v-list-item input[type="checkbox"]')
        expect(boxes().map(b => (b.element as HTMLInputElement).checked)).toEqual([true, true])

        const button = () => wrapper.findAll('.chrome-bar--bottom .v-btn').find(b => b.text().startsWith('Delete'))!
        await boxes()[0]!.setValue(false)
        await boxes()[1]!.setValue(false)
        expect(button().attributes('disabled')).toBeDefined()

        await boxes()[1]!.setValue(true)
        vm.deleteAll()
        await vi.waitFor(() => expect(vm.loading).toBe(false))
        expect(destroy.mock.calls.map((c: any[]) => c[0].id)).toEqual([2])
        // what is already deleted cannot be deleted again
        expect(button().attributes('disabled')).toBeDefined()
    })

    it('shows a spinner on an item while the deletion is running', async () => {
        const {wrapper, vm} = mountOpen()
        vm.loading = true
        await nextTick()
        expect(wrapper.findAll('.v-list-item')[0].find('.fa-spin').exists()).toBe(true)

        // and from the button itself: a second opening, deleting for real with a server that has not answered yet
        const destroy = vi.spyOn(ApiApi.prototype, 'apiFoodDestroy').mockReturnValue(new Promise<any>(() => {}))
        const real = mountOpen()
        await nextTick()
        const spinners = () => real.wrapper.findAll('.v-list-item').map(row => row.find('.fa-spin').exists())
        expect(spinners()).toEqual([false, false])

        await real.wrapper.findAll('.chrome-bar--bottom .v-btn').find(b => b.text().startsWith('Delete'))!.trigger('click')

        expect(spinners()).toEqual([true, true])
        destroy.mockRestore()
    })
})

describe('BatchDeleteDialog', () => {
    // the names are in the list once: not again in a subtitle
    it('does not repeat the names in a subtitle', async () => {
        const wrapper = mountDialog()
        expect(wrapper.findComponent({name: 'DialogShell'}).props('subTitle')).toBeFalsy()

        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const open = mount(BatchDeleteDialog, {
            props: {model: 'Food', items: [makeFood({name: 'Milk', id: 1}), makeFood({name: 'Eggs', id: 2})], modelValue: false},
            global: {plugins: [i18n], stubs: {VDialog: {inheritAttrs: false, template: '<div><slot /></div>'}}},
        })
        await open.setProps({modelValue: true})
        await flushPromises()

        expect([open.text().split('Milk').length - 1, open.text().split('Eggs').length - 1]).toEqual([1, 1])
    })
})

describe('BatchDeleteDialog, order of requests', () => {
    // deletes on one tree parent raced each other in treebeard when they were all sent at once
    it('deletes one item at a time', async () => {
        let finishFirst: () => void = () => {}
        const destroy = vi.spyOn(ApiApi.prototype, 'apiFoodDestroy')
            .mockImplementationOnce(() => new Promise<any>(resolve => finishFirst = () => resolve(undefined)))
            .mockResolvedValue(undefined as any)
        destroy.mockClear()
        const wrapper = mountDialog()
        const vm = wrapper.vm as any
        vm.itemsToDelete = [makeFood({name: 'Milk', id: 1}), makeFood({name: 'Eggs', id: 2})]
        vm.deleteAll()
        await flushPromises()

        expect(destroy).toHaveBeenCalledTimes(1)

        finishFirst()
        await vi.waitFor(() => expect(vm.loading).toBe(false))
        expect(destroy).toHaveBeenCalledTimes(2)
        destroy.mockRestore()
    })
})

// Regression coverage (not test-first): the dialog is mounted once and reused
describe('BatchDeleteDialog, reopened', () => {
    it('ticks every item again and shows no marks from the last run', async () => {
        vi.spyOn(ApiApi.prototype, 'apiFoodDestroy').mockResolvedValueOnce(undefined as any).mockRejectedValueOnce(new Error('boom'))
        const items = [makeFood({name: 'Milk', id: 1}), makeFood({name: 'Eggs', id: 2}), makeFood({name: 'Rye', id: 3})]
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const router = createTestRouter([{path: '/ingredient-editor', name: 'IngredientEditorPage', component: {template: '<div/>'}}])
        const wrapper = mount(BatchDeleteDialog, {
            props: {model: 'Food', items, modelValue: false},
            global: {plugins: [i18n, router], stubs: {VDialog: {inheritAttrs: false, template: '<div class="dialog-stub"><slot /></div>'}}},
        })
        const vm = wrapper.vm as any
        const boxes = () => wrapper.findAll('.v-list-item input[type="checkbox"]')
        await wrapper.setProps({modelValue: true})
        await flushPromises()
        await boxes()[2]!.setValue(false)
        await vm.deleteAll()
        await flushPromises()
        expect(wrapper.find('.v-list-item .fa-check').exists()).toBe(true)
        expect(wrapper.find('.v-list-item .fa-xmark').exists()).toBe(true)

        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({modelValue: true})
        await flushPromises()

        expect(boxes().map(b => (b.element as HTMLInputElement).checked)).toEqual([true, true, true])
        expect(wrapper.find('.v-list-item .fa-check').exists()).toBe(false)
        expect(wrapper.find('.v-list-item .fa-xmark').exists()).toBe(false)
    })

    it('counts a new untick as an unsaved change after a run that deleted something', async () => {
        const destroy = vi.spyOn(ApiApi.prototype, 'apiFoodDestroy').mockResolvedValue(undefined as any)
        const items = [makeFood({name: 'Milk', id: 1}), makeFood({name: 'Eggs', id: 2})]
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const wrapper = mount(BatchDeleteDialog, {
            props: {model: 'Food', items, modelValue: false},
            global: {plugins: [i18n], stubs: {VDialog: {inheritAttrs: false, template: '<div class="dialog-stub"><slot /></div>'}}},
        })
        const shell = () => wrapper.findComponent({name: 'DialogShell'})
        const boxes = () => wrapper.findAll('.v-list-item input[type="checkbox"]')
        await wrapper.setProps({modelValue: true})
        await flushPromises()
        await (wrapper.vm as any).deleteAll()
        await flushPromises()

        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({modelValue: true})
        await flushPromises()
        expect(shell().props('dirty')).toBe(false)

        await boxes()[0]!.setValue(false)

        expect(shell().props('dirty')).toBe(true)
        destroy.mockRestore()
    })
})

describe('BatchDeleteDialog, a delete the server refuses', () => {
    async function opened() {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const router = createTestRouter([{path: '/ingredient-editor', name: 'IngredientEditorPage', component: {template: '<div/>'}}])
        const wrapper = mount(BatchDeleteDialog, {
            props: {model: 'Food', items: [makeFood({name: 'Milk', id: 1}), makeFood({name: 'Eggs', id: 2})], modelValue: false},
            global: {plugins: [i18n, router], stubs: {VDialog: {inheritAttrs: false, template: '<div class="dialog-stub"><slot /></div>'}}},
        })
        await wrapper.setProps({modelValue: true})
        await flushPromises()
        return wrapper
    }

    it('reports the delete error with what the server answered', async () => {
        const failure = new Error('protected')
        const destroy = vi.spyOn(ApiApi.prototype, 'apiFoodDestroy').mockReset().mockRejectedValueOnce(failure).mockResolvedValue(undefined as any)
        const wrapper = await opened()
        addError.mockClear()

        await (wrapper.vm as any).deleteAll()
        await flushPromises()

        expect(addError.mock.calls).toEqual([[ErrorMessageType.DELETE_ERROR, failure]])
        destroy.mockRestore()
    })

    it('reports no change when nothing was deleted', async () => {
        const destroy = vi.spyOn(ApiApi.prototype, 'apiFoodDestroy').mockReset().mockRejectedValue(new Error('protected'))
        const wrapper = await opened()

        await (wrapper.vm as any).deleteAll()
        await flushPromises()

        expect(destroy).toHaveBeenCalledTimes(2)
        expect(wrapper.emitted('change')).toBeUndefined()
        destroy.mockRestore()
    })

    it('ignores a second start while the deletes are running', async () => {
        let finish: () => void = () => {}
        const destroy = vi.spyOn(ApiApi.prototype, 'apiFoodDestroy').mockReset().mockImplementationOnce(() => new Promise<any>(resolve => finish = () => resolve(undefined))).mockResolvedValue(undefined as any)
        const wrapper = await opened()

        void (wrapper.vm as any).deleteAll()
        void (wrapper.vm as any).deleteAll()
        await flushPromises()

        expect((wrapper.vm as any).failedItems).toEqual([])
        finish()
        await flushPromises()
        expect(destroy).toHaveBeenCalledTimes(2)
        destroy.mockRestore()
    })
})
