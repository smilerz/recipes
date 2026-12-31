import {describe, it, expect, vi, afterEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {nextTick} from 'vue'
import {createI18n} from 'vue-i18n'
import {makeFood} from '@/__tests__/factories'
import ModelMergeDialog from '@/components/dialogs/ModelMergeDialog.vue'
import {ApiApi} from '@/openapi'

afterEach(() => vi.restoreAllMocks())

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(ModelMergeDialog, {
        props: {model: 'Food', source: [makeFood({name: 'Milk'})], modelValue: false},
        global: {plugins: [i18n], stubs: {ModelSelect: true}},
    })
}

async function setOpen(wrapper: ReturnType<typeof mountDialog>, open: boolean) {
    await wrapper.setProps({modelValue: open})
    await nextTick()
}

describe('ModelMergeDialog', () => {
    // The list page mounts this dialog once and reuses it, so state from the previous merge
    // (picked target, per-item result icons, automate) used to survive into the next open.
    it('clears the previous target and results when reopened', async () => {
        const wrapper = mountDialog()
        const vm = wrapper.vm as any

        await setOpen(wrapper, true)
        vm.target = makeFood({name: 'Cream'})
        vm.updatedItems = [makeFood({name: 'Milk'})]
        vm.failedItems = [makeFood({name: 'Butter'})]
        vm.automate = true

        await setOpen(wrapper, false)
        await setOpen(wrapper, true)

        expect(vm.target).toBeNull()
        expect(vm.updatedItems).toEqual([])
        expect(vm.failedItems).toEqual([])
        expect(vm.automate).toBe(false)
    })

    // The merge .catch pushed the item into updatedItems, so a failed merge showed the green
    // success check and the red failure icon could never appear.
    it('marks an item as failed, not updated, when its merge request rejects', async () => {
        vi.spyOn(ApiApi.prototype, 'apiFoodMergeUpdate').mockRejectedValue(new Error('boom'))
        const wrapper = mountDialog()
        const vm = wrapper.vm as any

        await setOpen(wrapper, true)
        vm.target = makeFood({name: 'Cream'})
        vm.mergeModel()
        await vi.waitFor(() => expect(vm.loading).toBe(false))

        expect(vm.failedItems.map((i: any) => i.name)).toEqual(['Milk'])
        expect(vm.updatedItems).toEqual([])
    })

    it('marks an item as updated when its merge request succeeds', async () => {
        vi.spyOn(ApiApi.prototype, 'apiFoodMergeUpdate').mockResolvedValue({} as any)
        const wrapper = mountDialog()
        const vm = wrapper.vm as any

        await setOpen(wrapper, true)
        vm.target = makeFood({name: 'Cream'})
        vm.mergeModel()
        await vi.waitFor(() => expect(vm.loading).toBe(false))

        expect(vm.updatedItems.map((i: any) => i.name)).toEqual(['Milk'])
        expect(vm.failedItems).toEqual([])
    })

    // the list is where items are left out of the merge; their names are not repeated above it
    it('leaves an unchecked item out of the merge', async () => {
        const merge = vi.spyOn(ApiApi.prototype, 'apiFoodMergeUpdate').mockResolvedValue({} as any)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const wrapper = mount(ModelMergeDialog, {
            props: {model: 'Food', source: [makeFood({name: 'Milk', id: 1}), makeFood({name: 'Butter', id: 2})], modelValue: false},
            global: {plugins: [i18n], stubs: {ModelSelect: true, VDialog: {inheritAttrs: false, template: '<div><slot /></div>'}}},
        })
        const vm = wrapper.vm as any
        await setOpen(wrapper as any, true)
        expect(wrapper.findComponent({name: 'DialogShell'}).props('subTitle')).toBeFalsy()

        await wrapper.findAll('.v-list-item input[type="checkbox"]')[0]!.setValue(false)
        vm.target = makeFood({name: 'Cream', id: 3})
        vm.mergeModel()
        await vi.waitFor(() => expect(vm.loading).toBe(false))

        expect(merge.mock.calls.map((c: any[]) => c[0].id)).toEqual([2])
    })

    // merges into one target raced each other: the tree models move children without a transaction
    it('merges one item at a time', async () => {
        let finishFirst: () => void = () => {}
        const merge = vi.spyOn(ApiApi.prototype, 'apiFoodMergeUpdate')
            .mockImplementationOnce(() => new Promise<any>(resolve => finishFirst = () => resolve({})))
            .mockResolvedValue({} as any)
        const wrapper = mountDialog()
        const vm = wrapper.vm as any
        await wrapper.setProps({source: [makeFood({name: 'Milk', id: 1}), makeFood({name: 'Butter', id: 2})]})
        await setOpen(wrapper, true)
        vm.target = makeFood({name: 'Cream', id: 3})
        vm.mergeModel()
        await flushPromises()

        expect(merge).toHaveBeenCalledTimes(1)

        finishFirst()
        await vi.waitFor(() => expect(vm.loading).toBe(false))
        expect(merge).toHaveBeenCalledTimes(2)
    })
})

// Regression coverage (not test-first)
describe('ModelMergeDialog, items left out', () => {
    it('counts every item in again when reopened', async () => {
        const wrapper = mountDialog()
        const vm = wrapper.vm as any
        await setOpen(wrapper, true)
        vm.setIncluded(vm.sourceItems[0], false)
        expect(vm.chosen).toHaveLength(0)

        await setOpen(wrapper, false)
        await setOpen(wrapper, true)

        expect(vm.chosen.map((item: any) => item.name)).toEqual(['Milk'])
    })
})
