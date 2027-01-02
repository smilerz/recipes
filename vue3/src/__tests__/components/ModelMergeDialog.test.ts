import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, type PiniaPlugin } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeFood, makeUserPreference } from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({ value: false }),
}))

const {addErrorMock} = vi.hoisted(() => ({addErrorMock: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError: addErrorMock, addMessage: vi.fn(), addPreparedMessage: vi.fn()}),
}))

import ModelMergeDialog from '@/components/dialogs/ModelMergeDialog.vue'
import {ErrorMessageType} from '@/stores/MessageStore'
import {TFood, TUnit} from '@/types/Models'

describe('ModelMergeDialog', () => {
    beforeEach(() => {
        document.body.innerHTML = ''
        resetApiMock()
        apiMock.apiAutomationCreate = vi.fn().mockResolvedValue({})
    })

    function mountDialog(source = [makeFood({ id: 1, name: 'Butter' })], model = 'Food') {
        const prePopulate: PiniaPlugin = ({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
            }
        }
        const pinia = createPinia()
        pinia.use(prePopulate)

        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        const router = createRouter({
            history: createMemoryHistory(),
            routes: [{ path: '/', component: { template: '<div/>' } }],
        })

        return mount(ModelMergeDialog, {
            props: {
                model: model as any,
                source,
                activator: 'parent',
            },
            global: {
                plugins: [pinia, i18n, router],
                stubs: {
                    ModelSelect: { name: 'ModelSelect', props: ['model', 'modelValue'], emits: ['update:modelValue'], template: '<div class="stub-model-select"/>' },
                    VClosableCardTitle: { template: '<div class="stub-title"/>' },
                },
            },
        })
    }

    async function openDialog(wrapper: ReturnType<typeof mountDialog>) {
        await wrapper.setProps({ modelValue: true } as any)
        await flushPromises()
    }

    it.each(['Food', 'Unit'])('uses GenericModel for the specified model type (%s)', async (model) => {
        const merge = vi.fn().mockResolvedValue({})
        ;(apiMock as any)[`api${model}MergeUpdate`] = merge
        const wrapper = mountDialog(undefined, model)
        await openDialog(wrapper)

        const select = wrapper.findComponent({ name: 'ModelSelect' })
        expect(select.props('model')).toBe(model)
        // the header is the model's own too
        expect(wrapper.findComponent({name: 'DialogShell'}).props('icon')).toBe(model === 'Food' ? TFood.icon : TUnit.icon)
        select.vm.$emit('update:modelValue', { id: 9, name: 'Target' })
        await flushPromises()
        const button = [...document.body.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Merge (1)')!
        button.click()
        await flushPromises()

        expect(merge).toHaveBeenCalledWith({ id: 1, target: 9, [model.toLowerCase()]: {} })
    })

    it('accepts source items as props', async () => {
        const sources = [
            makeFood({ id: 1, name: 'Butter' }),
            makeFood({ id: 2, name: 'Margarine' }),
        ]
        const wrapper = mountDialog(sources)
        await openDialog(wrapper)

        const rows = [...document.body.querySelectorAll('.v-list-item')]
        // the rows that can be ticked are the sources, and nothing else can; the last row is the target, still unknown
        expect(rows.filter(row => row.querySelector('input[type="checkbox"]')).map(row => row.textContent?.trim())).toEqual(['Butter', 'Margarine'])
        expect(rows.at(-1)!.textContent?.trim()).toBe('?')
        expect([...document.body.querySelectorAll('.v-list-item input[type="checkbox"]')].map(box => [box.getAttribute('aria-label')?.trim(), (box as HTMLInputElement).checked]))
            .toEqual([['Butter', true], ['Margarine', true]])

        wrapper.findComponent({name: 'ModelSelect'}).vm.$emit('update:modelValue', {id: 9, name: 'Ghee'})
        await flushPromises()
        expect([...document.body.querySelectorAll('.v-list-item')].at(-1)!.textContent?.trim()).toBe('Ghee')
    })

    it('merges each source into the target and marks only the one that failed', async () => {
        const merge = vi.fn().mockRejectedValueOnce(new Error('in use')).mockResolvedValue({})
        ;(apiMock as any).apiFoodMergeUpdate = merge
        const wrapper = mountDialog([makeFood({id: 1, name: 'Butter'}), makeFood({id: 2, name: 'Margarine'})])
        await openDialog(wrapper)
        wrapper.findComponent({name: 'ModelSelect'}).vm.$emit('update:modelValue', {id: 9, name: 'Ghee'})
        await flushPromises()

        ;[...document.body.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Merge (2)')!.click()
        await flushPromises()

        expect(merge.mock.calls.map(c => [c[0].id, c[0].target])).toEqual([[1, 9], [2, 9]])
        const [butter, margarine] = [...document.body.querySelectorAll('.v-list-item')]
        expect(butter!.querySelector('.fa-xmark')).not.toBeNull()
        expect(butter!.querySelector('.fa-check')).toBeNull()
        expect(margarine!.querySelector('.fa-check')).not.toBeNull()
        expect(margarine!.querySelector('.fa-xmark')).toBeNull()
        expect(wrapper.emitted('change')).toHaveLength(1)
        wrapper.unmount()
    })
})

describe('ModelMergeDialog automation and guards', () => {
    const merge = vi.fn()

    beforeEach(() => {
        document.body.innerHTML = ''
        resetApiMock()
        merge.mockReset().mockResolvedValue({})
        ;(apiMock as any).apiFoodMergeUpdate = merge
        apiMock.apiAutomationCreate = vi.fn().mockResolvedValue({})
    })

    const two = () => [makeFood({id: 1, name: 'Butter'}), makeFood({id: 2, name: 'Margarine'})]

    async function opened(source = two(), model = 'Food') {
        const wrapper = mount(ModelMergeDialog, {
            props: {model: model as any, source, modelValue: false},
            global: {
                plugins: [createPinia(), createI18n({legacy: false, locale: 'en', messages: {en: {Merge: 'Merge', Automate: 'Automate'}}, missingWarn: false, fallbackWarn: false})],
                stubs: {ModelSelect: {name: 'ModelSelect', props: ['model', 'modelValue'], emits: ['update:modelValue'], template: '<div/>'}, VClosableCardTitle: true},
            },
        })
        await wrapper.setProps({modelValue: true})
        await flushPromises()
        return wrapper
    }

    const pickTarget = async (wrapper: Awaited<ReturnType<typeof opened>>, name = 'Ghee') => {
        wrapper.findComponent({name: 'ModelSelect'}).vm.$emit('update:modelValue', {id: 9, name})
        await flushPromises()
    }
    const automate = () => document.body.querySelector('.v-checkbox input') as HTMLInputElement | null
    const mergeButton = () => [...document.body.querySelectorAll('button')].find(b => b.textContent!.trim().startsWith('Merge ('))!
    const pressMerge = async () => {
        mergeButton().click()
        await flushPromises()
    }

    it('with Automate ticked, records an alias rule from each merged name to the target', async () => {
        const wrapper = await opened()
        await pickTarget(wrapper)
        automate()!.click()
        await flushPromises()

        await pressMerge()

        expect(apiMock.apiAutomationCreate.mock.calls.map((c: any[]) => c[0])).toEqual([
            {automation: {name: 'Merge Butter -> Ghee', param1: 'Butter', param2: 'Ghee', type: 'FOOD_ALIAS'}},
            {automation: {name: 'Merge Margarine -> Ghee', param1: 'Margarine', param2: 'Ghee', type: 'FOOD_ALIAS'}},
        ])
        wrapper.unmount()
    })

    it('cuts the name of the rule at 128 characters, not the names it matches', async () => {
        const long = 'x'.repeat(200)
        const wrapper = await opened([makeFood({id: 1, name: long})])
        await pickTarget(wrapper)
        automate()!.click()
        await flushPromises()

        await pressMerge()

        const {automation} = apiMock.apiAutomationCreate.mock.calls[0][0]
        expect(automation.name).toBe(`Merge ${long}`.substring(0, 128))
        expect(automation.param1).toBe(long)
        wrapper.unmount()
    })

    it('records no rule unless Automate is ticked', async () => {
        const wrapper = await opened()
        await pickTarget(wrapper)
        expect(automate()!.checked).toBe(false)

        await pressMerge()

        expect(merge).toHaveBeenCalledTimes(2)
        expect(apiMock.apiAutomationCreate).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it('records no rule for a merge that failed', async () => {
        merge.mockRejectedValueOnce(new Error('in use'))
        const wrapper = await opened()
        await pickTarget(wrapper)
        automate()!.click()
        await flushPromises()

        await pressMerge()

        expect(apiMock.apiAutomationCreate.mock.calls.map((c: any[]) => c[0].automation.param1)).toEqual(['Margarine'])
        wrapper.unmount()
    })

    it('reports a rule that could not be recorded and goes on merging', async () => {
        const failure = new Error('refused')
        apiMock.apiAutomationCreate.mockRejectedValueOnce(failure)
        const wrapper = await opened()
        addErrorMock.mockClear()
        await pickTarget(wrapper)
        automate()!.click()
        await flushPromises()

        await pressMerge()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.UPDATE_ERROR, failure]])
        expect(merge).toHaveBeenCalledTimes(2)
        expect(apiMock.apiAutomationCreate).toHaveBeenCalledTimes(2)
        expect(document.body.querySelectorAll('.v-list-item .fa-check')).toHaveLength(2)
        expect(wrapper.emitted('change')).toHaveLength(1)
        wrapper.unmount()
    })

    it('offers no Automate for a model that has no alias rule', async () => {
        const wrapper = await opened(two(), 'SupermarketCategory')

        expect(mergeButton()).toBeDefined()
        expect(automate()).toBeNull()
        wrapper.unmount()
    })

    it('does nothing without a target: Merge is disabled, and merging anyway sends nothing', async () => {
        const wrapper = await opened()
        expect(mergeButton().disabled).toBe(true)

        await (wrapper.vm as any).mergeModel()
        await flushPromises()

        expect(merge).not.toHaveBeenCalled()
        expect(wrapper.emitted('change')).toBeUndefined()
        expect(wrapper.findComponent({name: 'DialogShell'}).props('loading')).toBe(false)

        await pickTarget(wrapper)
        expect(mergeButton().disabled).toBe(false)
        wrapper.unmount()
    })

    const ticks = () => [...document.body.querySelectorAll('.v-list-item input[type="checkbox"]')] as HTMLInputElement[]
    const targetRow = () => [...document.body.querySelectorAll('.v-list-item')].at(-1)!.textContent!.trim()
    const reopen = async (wrapper: Awaited<ReturnType<typeof opened>>) => {
        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({modelValue: true})
        await flushPromises()
    }

    // The list page mounts this dialog once and reuses it, so state from the previous merge
    // (picked target, per-item result icons, automate) used to survive into the next open.
    it('clears the previous target, results and Automate when reopened', async () => {
        merge.mockRejectedValueOnce(new Error('in use'))
        const wrapper = await opened()
        await pickTarget(wrapper)
        automate()!.click()
        await flushPromises()
        await pressMerge()
        expect(document.body.querySelectorAll('.v-list-item .fa-xmark, .v-list-item .fa-check')).toHaveLength(2)

        await reopen(wrapper)

        expect(targetRow()).toBe('?')
        expect(document.body.querySelectorAll('.v-list-item .fa-xmark, .v-list-item .fa-check')).toHaveLength(0)
        expect(automate()!.checked).toBe(false)
        wrapper.unmount()
    })

    // the list is where items are left out of the merge; their names are not repeated above it
    it('leaves an unticked item out of the merge, and counts it in again when reopened', async () => {
        const wrapper = await opened()
        expect(wrapper.findComponent({name: 'DialogShell'}).props('subTitle')).toBeFalsy()
        ticks()[0]!.click()
        await flushPromises()
        await pickTarget(wrapper)
        expect(mergeButton().textContent!.trim()).toBe('Merge (1)')

        await pressMerge()
        expect(merge.mock.calls.map(c => c[0].id)).toEqual([2])

        await reopen(wrapper)
        expect(ticks().map(box => box.checked)).toEqual([true, true])
        expect(mergeButton().textContent!.trim()).toBe('Merge (2)')
        wrapper.unmount()
    })

    const pickOwn = async (wrapper: Awaited<ReturnType<typeof opened>>, id: number) => {
        wrapper.findComponent({name: 'ModelSelect'}).vm.$emit('update:modelValue', {id, name: 'Butter'})
        await flushPromises()
    }

    it('does not merge the target into itself', async () => {
        const wrapper = await opened()
        await pickOwn(wrapper, 1)
        expect(mergeButton().textContent!.trim()).toBe('Merge (1)')

        await pressMerge()

        expect(merge.mock.calls.map(c => [c[0].id, c[0].target])).toEqual([[2, 1]])
        wrapper.unmount()
    })

    it('reports no change when nothing could be merged, and shows a retry that works as merged', async () => {
        merge.mockRejectedValueOnce(new Error('in use')).mockRejectedValueOnce(new Error('in use'))
        const wrapper = await opened()
        await pickTarget(wrapper)

        await pressMerge()
        expect(wrapper.emitted('change')).toBeUndefined()

        await pressMerge()
        expect(wrapper.emitted('change')).toHaveLength(1)
        expect(document.body.querySelectorAll('.v-list-item .fa-xmark')).toHaveLength(0)
        expect(document.body.querySelectorAll('.v-list-item .fa-check')).toHaveLength(2)
        wrapper.unmount()
    })

    // merges into one target raced each other: the tree models move children without a transaction
    it('merges one item at a time', async () => {
        let finishFirst: () => void = () => {}
        merge.mockImplementationOnce(() => new Promise<any>(resolve => finishFirst = () => resolve({})))
        const wrapper = await opened()
        await pickTarget(wrapper)

        await pressMerge()
        expect(merge).toHaveBeenCalledTimes(1)

        finishFirst()
        await flushPromises()
        expect(merge).toHaveBeenCalledTimes(2)
        wrapper.unmount()
    })

    it('reports a merge the server refuses, with what it answered', async () => {
        const failure = new Error('Cannot merge with child object!')
        merge.mockRejectedValueOnce(failure)
        const wrapper = await opened()
        addErrorMock.mockClear()
        await pickTarget(wrapper)

        await pressMerge()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.UPDATE_ERROR, failure]])
        wrapper.unmount()
    })
})
