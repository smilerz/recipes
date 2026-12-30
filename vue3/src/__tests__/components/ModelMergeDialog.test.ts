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

import ModelMergeDialog from '@/components/dialogs/ModelMergeDialog.vue'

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

        const rows = [...document.body.querySelectorAll('.v-list-item')].map(row => row.textContent?.trim())
        expect(rows).toEqual(['Butter', 'Margarine', '', '?'])
        expect([...document.body.querySelectorAll('.v-list-item input[type="checkbox"]')].map(box => [box.getAttribute('aria-label')?.trim(), (box as HTMLInputElement).checked]))
            .toEqual([['Butter', true], ['Margarine', true]])

        wrapper.findComponent({name: 'ModelSelect'}).vm.$emit('update:modelValue', {id: 9, name: 'Ghee'})
        await flushPromises()
        expect([...document.body.querySelectorAll('.v-list-item')].at(-1)!.textContent?.trim()).toBe('Ghee')
    })

    it('merges each source into the target in turn and marks only the one that failed', async () => {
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
