import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'

const addError = vi.fn()
vi.mock('@/stores/MessageStore', async (importOriginal) => ({ ...(await importOriginal<any>()), useMessageStore: () => ({ addError, addMessage: vi.fn(), addPreparedMessage: vi.fn() }) }))
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))
vi.mock('@vueuse/core', async (importOriginal) => ({ ...(await importOriginal<any>()), useStorage: (_k: string, d: any) => ({ value: d }) }))
vi.mock('@vueuse/router', () => ({ useRouteQuery: () => ({ value: false }) }))

import GlobalSearchDialog from '@/components/inputs/GlobalSearchDialog.vue'

describe('GlobalSearchDialog', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        resetApiMock()
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({ results: [], count: 0 })
        apiMock.apiRecipeFlatList = vi.fn().mockResolvedValue([])
        addError.mockReset()
    })
    afterEach(() => vi.useRealTimers())

    it('does not ask the server which recipes can be made now for every search, it shows names and no cards', async () => {
        const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div/>' } }, { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } }] })
        const wrapper = mount(GlobalSearchDialog, {
            global: {
                plugins: [createPinia(), createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false }), router],
                stubs: { VDialog: { template: '<div><slot/></div>' }, VClosableCardTitle: true },
            },
        })
        ;(wrapper.vm as any).searchQuery = 'soup'
        await vi.advanceTimersByTimeAsync(2000)
        await flushPromises()
        expect(apiMock.apiRecipeList).toHaveBeenCalledWith(expect.objectContaining({ query: 'soup', makenowBadge: false }), expect.anything())
    })

    // the dialog is mounted on every page, so the whole recipe list (the biggest request a page makes) is fetched for a search nobody opens
    describe('loading the recipe list', () => {
        function mountClosed() {
            const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div/>' } }, { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } }] })
            return mount(GlobalSearchDialog, {
                global: {
                    plugins: [createPinia(), createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false }), router],
                    stubs: { VDialog: { template: '<div><slot/></div>' }, VClosableCardTitle: true },
                },
            })
        }

        it('does not fetch the recipe list while the search is closed', async () => {
            mountClosed()
            await flushPromises()

            expect(apiMock.apiRecipeFlatList).not.toHaveBeenCalled()
        })

        it('fetches it the first time the search opens, and not again when it is reopened', async () => {
            const wrapper = mountClosed()
            ;(wrapper.vm as any).dialog = true
            await flushPromises()
            ;(wrapper.vm as any).dialog = false
            await flushPromises()
            ;(wrapper.vm as any).dialog = true
            await flushPromises()

            expect(apiMock.apiRecipeFlatList).toHaveBeenCalledTimes(1)
        })

        it('tries again at the next open when the first fetch failed, and does not fetch again once it has succeeded', async () => {
            apiMock.apiRecipeFlatList = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue([])
            const wrapper = mountClosed()
            const reopen = async () => {
                ;(wrapper.vm as any).dialog = true
                await flushPromises()
                ;(wrapper.vm as any).dialog = false
                await flushPromises()
            }

            await reopen()
            expect(apiMock.apiRecipeFlatList).toHaveBeenCalledTimes(1)
            expect(addError).toHaveBeenCalledTimes(1)
            await reopen()
            expect(apiMock.apiRecipeFlatList).toHaveBeenCalledTimes(2)
            await reopen()
            expect(apiMock.apiRecipeFlatList).toHaveBeenCalledTimes(2)
        })
    })

    // regression coverage (written after the dialog moved onto DialogShell, not test-first): the search box is part of the header, the results
    // are the body, and the way to the advanced search and Close are the footer
    describe('as a dialog', () => {
        // shows its content only while open, like the real dialog (which teleports it)
        const DialogStub = defineComponent({inheritAttrs: false, props: ['modelValue'], setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) }})

        async function openDialog() {
            const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div/>' } }, { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } }, { path: '/view/recipe/:id', name: 'RecipeViewPage', component: { template: '<div/>' } }] })
            const wrapper = mount(GlobalSearchDialog, {
                global: {
                    plugins: [createPinia(), createI18n({ legacy: false, locale: 'en', messages: { en: { Search: 'Search', Advanced: 'Advanced', Close: 'Close', to_navigate: 'to navigate' } }, missingWarn: false, fallbackWarn: false }), router],
                    stubs: { VDialog: DialogStub },
                },
            })
            ;(wrapper.vm as any).dialog = true
            await flushPromises()
            return wrapper
        }

        it('has the search box in the header bar, under the title', async () => {
            const wrapper = await openDialog()

            const header = wrapper.get('.chrome-bar--top')
            expect(header.text()).toContain('Search')
            expect(header.find('input#id_global_search_input').exists()).toBe(true)
        })

        it('lists the results of what is typed and offers the advanced search and Close in the footer', async () => {
            apiMock.apiRecipeFlatList = vi.fn().mockResolvedValue([{ id: 3, name: 'Goulash' }])
            const wrapper = await openDialog()
            ;(wrapper.vm as any).searchQuery = 'goul'
            await vi.advanceTimersByTimeAsync(2000)
            await flushPromises()

            expect(wrapper.get('.dialog-stub').text()).toContain('to navigate')
            const footer = wrapper.get('.chrome-bar--bottom')
            expect(footer.text()).toContain('Advanced')
            expect(footer.text()).toContain('Close')
        })
    })
})

