import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeRecipeBook, makeUser, makeUserFileView } from '@/__tests__/factories'
import { mountPage } from '@/__tests__/pages/page-mount-helper'
import { SEARCH_DEBOUNCE_MS } from '@/utils/utils'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

const addError = vi.hoisted(() => vi.fn())
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addMessage: vi.fn()}),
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

import BooksPage from '@/pages/BooksPage.vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {ErrorMessageType} from '@/stores/MessageStore'

describe('BooksPage', () => {
    beforeEach(() => {
        resetApiMock()
        addError.mockReset()
    })

    // the head is one bar: the Books title with the create button, and the search
    it('has the title, the create button and the search in one bar', async () => {
        apiMock.apiRecipeBookList.mockResolvedValue({ results: [], count: 0 })
        const wrapper = mountPage(BooksPage)
        await flushPromises()
        const bar = wrapper.get('.chrome-bar--top')

        expect(bar.text()).toContain('Books')
        expect(bar.find('[data-test="page-back"]').exists()).toBe(true)
        expect(bar.find('input').exists()).toBe(true)
        expect(bar.find('.v-btn.bg-success').exists()).toBe(true)
    })

    // the page had no paging bar: no way past the first page of books, and nothing at the bottom for a peek button
    it('pages the books with the shared bar, and starts a new search at the first page', async () => {
        vi.useFakeTimers()
        apiMock.apiRecipeBookList.mockResolvedValue({ results: [makeRecipeBook({ id: 1, name: 'Favorites' })], count: 120 })
        const wrapper = mountPage(BooksPage)
        await flushPromises()
        const lastRequest = () => apiMock.apiRecipeBookList.mock.lastCall![0]
        expect(lastRequest()).toMatchObject({ page: 1, pageSize: 50 })
        expect(wrapper.get('[data-test="page-range"]').text()).toContain('120')
        expect(wrapper.get('[data-test="pagination-bar"]').element.closest('.v-container')).toBeNull()

        await wrapper.get('[data-test="page-next"]').trigger('click')
        await flushPromises()
        expect(lastRequest()).toMatchObject({ page: 2 })

        await wrapper.get('input').setValue('week')
        await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)
        await flushPromises()
        expect(lastRequest()).toMatchObject({ page: 1, query: 'week' })
        vi.useRealTimers()
    })

    it('renders book cards from API response', async () => {
        const books = [
            makeRecipeBook({ id: 1, name: 'Favorites' }),
            makeRecipeBook({ id: 2, name: 'Weeknight Dinners' }),
        ]
        apiMock.apiRecipeBookList.mockResolvedValue({ results: books, count: 2 })

        const wrapper = mountPage(BooksPage)
        await flushPromises()

        expect(wrapper.text()).toContain('Favorites')
        expect(wrapper.text()).toContain('Weeknight Dinners')
        expect(wrapper.findAll('.v-card-subtitle')).toHaveLength(2)
    })

    it('shows the cover image when a book has one set', async () => {
        const books = [
            makeRecipeBook({ id: 1, name: 'Favorites', image: makeUserFileView({ preview: '/media/covers/favorites.jpg' }) }),
        ]
        apiMock.apiRecipeBookList.mockResolvedValue({ results: books, count: 1 })

        const wrapper = mountPage(BooksPage)
        await flushPromises()

        expect(wrapper.find('.crop-image').exists()).toBe(true)
    })

    it('shows no cover image when a book has none set', async () => {
        const books = [
            makeRecipeBook({ id: 1, name: 'Favorites', image: undefined }),
        ]
        apiMock.apiRecipeBookList.mockResolvedValue({ results: books, count: 1 })

        const wrapper = mountPage(BooksPage)
        await flushPromises()

        expect(wrapper.find('.crop-image').exists()).toBe(false)
    })

    // typing on cancels the search before it, which is not an error
    it('does not report a search that a newer one cancelled', async () => {
        const aborted = Object.assign(new Error('fetch'), {cause: {name: 'AbortError'}})
        apiMock.apiRecipeBookList.mockRejectedValue(aborted)
        const wrapper = mountPage(BooksPage)
        await flushPromises()

        expect(addError).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it('reports a failed load as a fetch error, with the error itself', async () => {
        const failure = new Error('server down')
        apiMock.apiRecipeBookList.mockRejectedValue(failure)
        const wrapper = mountPage(BooksPage)
        await flushPromises()

        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        wrapper.unmount()
    })

    it('keeps the books already shown when loading the next page fails', async () => {
        apiMock.apiRecipeBookList
            .mockResolvedValueOnce({ results: [makeRecipeBook({ id: 1, name: 'Favorites' })], count: 120 })
            .mockRejectedValueOnce(new Error('server down'))
        const wrapper = mountPage(BooksPage)
        await flushPromises()

        await wrapper.get('[data-test="page-next"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiRecipeBookList).toHaveBeenCalledTimes(2)
        expect(wrapper.text()).toContain('Favorites')
        expect(addError).toHaveBeenCalledTimes(1)
        wrapper.unmount()
    })

    it('says there is nothing when no book comes back, rather than showing a blank page', async () => {
        apiMock.apiRecipeBookList.mockResolvedValue({ results: [], count: 0 })
        const wrapper = mountPage(BooksPage)
        await flushPromises()
        expect(wrapper.find('.state-block--empty').exists()).toBe(true)
        expect(wrapper.find('.v-card-subtitle').exists()).toBe(false)
        wrapper.unmount()
    })
})

describe('BooksPage read states', () => {
    beforeEach(() => {
        resetApiMock()
        addError.mockReset()
    })

    it('does not say there are no books before the first answer', () => {
        apiMock.apiRecipeBookList.mockReturnValue(new Promise(() => {}))
        const wrapper = mountPage(BooksPage)
        expect(wrapper.find('.state-block--empty').exists()).toBe(false)
        expect(wrapper.find('.state-block--loading').exists()).toBe(true)
        wrapper.unmount()
    })

    it('says a later page failed, above the books that stay, and Retry asks for it again', async () => {
        apiMock.apiRecipeBookList
            .mockResolvedValueOnce({ results: [makeRecipeBook({ id: 1, name: 'Favorites' })], count: 120 })
            .mockRejectedValueOnce(new Error('server down'))
            .mockResolvedValue({ results: [makeRecipeBook({ id: 2, name: 'Second page' })], count: 120 })
        const wrapper = mountPage(BooksPage)
        await flushPromises()
        await wrapper.get('[data-test="page-next"]').trigger('click')
        await flushPromises()

        expect(wrapper.find('.request-state__bar').exists()).toBe(true)
        expect(wrapper.text()).toContain('Favorites')
        await wrapper.get('.request-state__bar button').trigger('click')
        await flushPromises()

        expect(apiMock.apiRecipeBookList.mock.lastCall![0]).toMatchObject({ page: 2 })
        expect(wrapper.text()).toContain('Second page')
        expect(wrapper.find('.request-state__bar').exists()).toBe(false)
        wrapper.unmount()
    })
})

describe('BooksPage failed load and books of others', () => {
    beforeEach(() => {
        resetApiMock()
        addError.mockReset()
    })

    it('says the load failed, not that there are no books, and Retry asks again', async () => {
        apiMock.apiRecipeBookList.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ results: [], count: 0 })
        const wrapper = mountPage(BooksPage)
        await flushPromises()

        expect(wrapper.find('.state-block--error').exists()).toBe(true)
        expect(wrapper.find('.state-block--empty').exists()).toBe(false)

        await wrapper.get('[data-test="error-state-retry"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiRecipeBookList).toHaveBeenCalledTimes(2)
        expect(wrapper.find('.state-block--error').exists()).toBe(false)
        expect(wrapper.find('.state-block--empty').exists()).toBe(true)
        wrapper.unmount()
    })

    it('offers Edit on the books of the user only, since the server refuses the others', async () => {
        apiMock.apiRecipeBookList.mockResolvedValue({ results: [
            makeRecipeBook({ id: 1, name: 'Mine', createdBy: makeUser({ id: 1 }) }),
            makeRecipeBook({ id: 2, name: 'Shared', createdBy: makeUser({ id: 2 }) }),
        ], count: 2 })
        const wrapper = mountPage(BooksPage)
        useUserPreferenceStore().userSettings = { user: { id: 1 } } as any
        await flushPromises()

        const buttons = wrapper.findAll('.v-card-actions').map(a => a.findAll('.v-btn').map(b => b.text()))
        expect(buttons).toEqual([['Edit', 'View'], ['View']])
        wrapper.unmount()
    })
})

describe('BooksPage a book created after the list failed', () => {
    it('shows the books again', async () => {
        resetApiMock()
        addError.mockReset()
        apiMock.apiRecipeBookList
            .mockRejectedValueOnce(new Error('server down'))
            .mockResolvedValue({ results: [makeRecipeBook({ id: 9, name: 'Brand new' })], count: 1 })
        const EditDialog = defineComponent({ name: 'ModelEditDialog', props: ['item', 'model'], emits: ['create', 'delete'], template: '<div/>' })
        const wrapper = mountPage(BooksPage, { global: { stubs: { ModelEditDialog: EditDialog } } })
        await flushPromises()

        wrapper.findComponent(EditDialog).vm.$emit('create', makeRecipeBook({ id: 9, name: 'Brand new' }))
        await flushPromises()

        expect(wrapper.text()).toContain('Brand new')
        wrapper.unmount()
    })
})

describe('BooksPage requests and changes', () => {
    beforeEach(() => {
        resetApiMock()
        addError.mockReset()
    })
    afterEach(() => {
        vi.useRealTimers()
    })

    it('cancels the pending search when typing goes on, and does not say there are no books while the new one is loading', async () => {
        vi.useFakeTimers()
        const signals: AbortSignal[] = []
        apiMock.apiRecipeBookList.mockImplementation((_params: any, init: any) => new Promise((_resolve, reject) => {
            signals.push(init.signal)
            init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
        }))
        const wrapper = mountPage(BooksPage)
        await flushPromises()

        await wrapper.get('input').setValue('week')
        await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)
        await flushPromises()

        expect(signals).toHaveLength(2)
        expect(signals[0].aborted).toBe(true)
        expect(signals[1].aborted).toBe(false)
        expect(addError).not.toHaveBeenCalled()
        expect(wrapper.find('.state-block--empty').exists()).toBe(false)
    })

    const EditDialog = defineComponent({ name: 'ModelEditDialog', props: ['item', 'model'], emits: ['create', 'delete'], template: '<div/>' })

    it('adds a card for a created book and takes away the card of a deleted one', async () => {
        const first = makeRecipeBook({ id: 1, name: 'Favorites' })
        const second = makeRecipeBook({ id: 2, name: 'Weeknights' })
        apiMock.apiRecipeBookList.mockResolvedValue({ results: [first, second], count: 2 })
        const wrapper = mountPage(BooksPage, { global: { stubs: { ModelEditDialog: EditDialog } } })
        await flushPromises()
        const titles = () => wrapper.findAll('.v-card-title').map(t => t.text())
        const dialogs = () => wrapper.findAllComponents(EditDialog)

        dialogs().find(d => !d.props('item'))!.vm.$emit('create', makeRecipeBook({ id: 3, name: 'Drinks' }))
        await flushPromises()
        expect(titles()).toEqual(['Favorites', 'Weeknights', 'Drinks'])

        dialogs().find(d => d.props('item')?.id === 2)!.vm.$emit('delete', second)
        await flushPromises()
        expect(titles()).toEqual(['Favorites', 'Drinks'])
    })

    it('counts a created book in and a deleted one out of the total the paging bar shows', async () => {
        const first = makeRecipeBook({ id: 1, name: 'Favorites' })
        apiMock.apiRecipeBookList.mockResolvedValue({ results: [first], count: 120 })
        const wrapper = mountPage(BooksPage, { global: { stubs: { ModelEditDialog: EditDialog } } })
        await flushPromises()
        const total = () => wrapper.findComponent({ name: 'PaginationBar' }).props('itemsLength')
        const dialogs = () => wrapper.findAllComponents(EditDialog)

        dialogs().find(d => !d.props('item'))!.vm.$emit('create', makeRecipeBook({ id: 3, name: 'Drinks' }))
        await flushPromises()
        expect(total()).toBe(121)

        dialogs().find(d => d.props('item')?.id === 1)!.vm.$emit('delete', first)
        await flushPromises()
        expect(total()).toBe(120)
    })
})
