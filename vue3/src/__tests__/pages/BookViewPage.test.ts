import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeRecipeBook, makeRecipeBookEntry, makeRecipeOverview } from '@/__tests__/factories'
import { mountPage } from '@/__tests__/pages/page-mount-helper'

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

// the message store can only be created inside a component's setup, and this page first uses it when a fetch fails
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError}),
}))

// jsdom is narrower than the md breakpoint; let a test choose the layout
const { desktop, addError } = vi.hoisted(() => ({ desktop: { on: false }, addError: vi.fn() }))
vi.mock('vuetify', async (importOriginal) => {
    const original = await importOriginal<any>()
    const { computed } = await import('vue')
    return {
        ...original,
        useDisplay: () => {
            const real = original.useDisplay()
            return new Proxy(real, { get: (target, key) => key === 'mdAndUp' ? computed(() => desktop.on) : (target as any)[key] })
        },
    }
})

import BookViewPage from '@/pages/BookViewPage.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

describe('BookViewPage', () => {
    beforeEach(() => {
        resetApiMock()
        addError.mockReset()
    })

    function mountBookPage(bookId = '1') {
        return mountPage(BookViewPage, {
            props: { bookId },
        })
    }

    it('shows an empty book with its name, no cards and both turn buttons disabled', async () => {
        apiMock.apiRecipeBookRetrieve.mockResolvedValue(makeRecipeBook({ id: 1, name: 'Favorites' }))
        apiMock.apiRecipeBookEntryList.mockResolvedValue({ results: [], count: 0, next: null })

        const wrapper = mountBookPage()
        await flushPromises()

        expect(wrapper.text()).toContain('Favorites')
        expect(wrapper.find('.stub-book-entry-card').exists()).toBe(false)
        expect(wrapper.find('[data-testid="book-previous"]').attributes('disabled')).toBeDefined()
        expect(wrapper.find('[data-testid="book-next"]').attributes('disabled')).toBeDefined()
    })

    // an empty description block is a blank strip above the table of contents
    it.each([['', false], ['Winter drinks', true]])('shows the description block only when there is one (%s)', async (description, shown) => {
        apiMock.apiRecipeBookRetrieve.mockResolvedValue(makeRecipeBook({ id: 1, description }))
        apiMock.apiRecipeBookEntryList.mockResolvedValue({ results: [], count: 0, next: null })

        const wrapper = mountBookPage()
        await flushPromises()

        expect(wrapper.find('[data-test="book-description"]').exists()).toBe(shown)
    })

    // a book that is not there, or could not be fetched, says so on the page instead of leaving it blank
    it('says the book is not found when the server has none with that id', async () => {
        apiMock.apiRecipeBookRetrieve.mockRejectedValue({response: {status: 404}})

        const wrapper = mountBookPage('999')
        await flushPromises()

        expect(wrapper.get('[data-test="book-not-found"]').text()).toContain('NotFound')
        expect(wrapper.find('[data-testid="book-next"]').exists()).toBe(false)
    })

    it('says the fetch failed, for any other failure', async () => {
        apiMock.apiRecipeBookRetrieve.mockRejectedValue({response: {status: 500}})

        const wrapper = mountBookPage()
        await flushPromises()

        expect(wrapper.get('[data-test="book-not-found"]').text()).toContain('err_fetching_resource')
    })

    // the book's name is the title of the page's head, with Back (it is reached from the books)
    it('has the book name as the title of its head, with a Back button', async () => {
        apiMock.apiRecipeBookRetrieve.mockResolvedValue(makeRecipeBook({ name: 'Holiday Recipes' }))
        apiMock.apiRecipeBookEntryList.mockResolvedValue({ results: [], count: 0, next: null })

        const wrapper = mountBookPage()
        await flushPromises()

        expect(wrapper.get('[data-test="page-title"]').text()).toBe('Holiday Recipes')
        expect(wrapper.find('[data-test="page-back"]').exists()).toBe(true)
    })

    it('calls apiRecipeBookRetrieve with bookId prop', async () => {
        apiMock.apiRecipeBookRetrieve.mockResolvedValue(makeRecipeBook())
        apiMock.apiRecipeBookEntryList.mockResolvedValue({ results: [], count: 0, next: null })

        mountBookPage('42')
        await flushPromises()

        expect(apiMock.apiRecipeBookRetrieve).toHaveBeenCalledWith({ id: '42' })
    })

    it('loads book entries after book loads', async () => {
        apiMock.apiRecipeBookRetrieve.mockResolvedValue(makeRecipeBook({ id: 1 }))
        apiMock.apiRecipeBookEntryList.mockResolvedValue({
            results: [
                makeRecipeBookEntry({ recipeContent: makeRecipeOverview({ name: 'Cookies' }) }),
                makeRecipeBookEntry({ recipeContent: makeRecipeOverview({ name: 'Cake' }) }),
            ],
            count: 2,
            next: null,
        })

        const wrapper = mountBookPage()
        await flushPromises()

        expect(apiMock.apiRecipeBookEntryList).toHaveBeenCalled()
        expect(wrapper.find('.stub-book-entry-card').exists()).toBe(true)
        expect(apiMock.apiRecipeBookEntryList.mock.calls).toEqual([[{ book: '1', page: 1, pageSize: 50 }]])
        expect(wrapper.get('[data-test="page-range"]').text()).toBe('1-1 / 2')
    })

    describe('paging through the recipes', () => {
        async function mountBookOf(count: number) {
            apiMock.apiRecipeBookRetrieve.mockResolvedValue(makeRecipeBook({ id: 1 }))
            apiMock.apiRecipeBookEntryList.mockResolvedValue({
                results: Array.from({ length: count }, (_, i) => makeRecipeBookEntry({ id: i + 1, recipeContent: makeRecipeOverview({ id: i + 1, name: `Recipe ${i + 1}` }) })),
                count,
                next: null,
            })
            const wrapper = mountBookPage()
            await flushPromises()
            return wrapper
        }

        beforeEach(() => {
            desktop.on = false
        })

        it('pages with the shared bar at the bottom, not numbered pages', async () => {
            const wrapper = await mountBookOf(3)
            const range = () => wrapper.get('.chrome-bar--bottom [data-test="page-range"]').text()

            expect(wrapper.find('.v-pagination').exists()).toBe(false)
            expect(range()).toBe('1-1 / 3')

            await wrapper.get('[data-test="page-next"]').trigger('click')

            expect(range()).toBe('2-2 / 3')
            expect(wrapper.find('[data-testid="book-previous"]').attributes('disabled')).toBeUndefined()
        })

        it('does not float arrows over the recipes', async () => {
            const wrapper = await mountBookOf(3)
            expect(wrapper.findComponent({ name: 'VWindow' }).props('showArrows')).toBeFalsy()
            expect(wrapper.find('.v-window__controls').exists()).toBe(false)
        })

        it('turns the pages with buttons beside the recipes, not over them', async () => {
            const wrapper = await mountBookOf(3)
            const window = wrapper.findComponent({ name: 'VWindow' })
            expect(window.props('modelValue')).toBe(0)
            expect(wrapper.find('[data-testid="book-previous"]').attributes('disabled')).toBeDefined()

            await wrapper.find('[data-testid="book-next"]').trigger('click')
            expect(window.props('modelValue')).toBe(1)
            expect(wrapper.find('[data-testid="book-previous"]').attributes('disabled')).toBeUndefined()

            await wrapper.find('[data-testid="book-next"]').trigger('click')
            await wrapper.find('[data-testid="book-next"]').trigger('click')
            expect(window.props('modelValue')).toBe(2)
            expect(wrapper.find('[data-testid="book-next"]').attributes('disabled')).toBeDefined()
        })

        it('does not turn back past the first recipe when the table of contents landed on the second', async () => {
            desktop.on = true
            const wrapper = await mountBookOf(5)
            const window = wrapper.findComponent({ name: 'VWindow' })
            await wrapper.find('.v-expansion-panel-title').trigger('click')
            const entry = wrapper.findAll('.v-expansion-panel-text .v-list-item').find(i => i.text().includes('Recipe 2'))
            expect(entry, 'table of contents entry of Recipe 2').toBeTruthy()
            await entry!.trigger('click')
            expect(window.props('modelValue')).toBe(1)

            await wrapper.find('[data-testid="book-previous"]').trigger('click')
            expect(window.props('modelValue')).toBe(0)
            expect(wrapper.find('[data-testid="book-previous"]').attributes('disabled')).toBeDefined()
        })

        it('turns two recipes at a time on a wide screen', async () => {
            desktop.on = true
            const wrapper = await mountBookOf(5)
            const window = wrapper.findComponent({ name: 'VWindow' })
            await wrapper.find('[data-testid="book-next"]').trigger('click')
            expect(window.props('modelValue')).toBe(2)
            await wrapper.find('[data-testid="book-next"]').trigger('click')
            expect(window.props('modelValue')).toBe(4)
            expect(wrapper.find('[data-testid="book-next"]').attributes('disabled')).toBeDefined()
        })

    })

    it('displays shared users when present', async () => {
        const book = makeRecipeBook({
            shared: [{ id: 2, username: 'chef', displayName: 'Chef Bob' } as any],
        })
        apiMock.apiRecipeBookRetrieve.mockResolvedValue(book)
        apiMock.apiRecipeBookEntryList.mockResolvedValue({ results: [], count: 0, next: null })

        const wrapper = mountBookPage()
        await flushPromises()

        expect(wrapper.text()).toContain('Chef Bob')
    })
})

describe('BookViewPage loading all the recipes of a book', () => {
    const entry = (id: number) => makeRecipeBookEntry({ id, recipeContent: makeRecipeOverview({ id, name: `Recipe ${id}` }) })
    const recipe = (id: number) => makeRecipeOverview({ id, name: `Recipe ${id}` })

    async function mountBook() {
        const wrapper = mountPage(BookViewPage, { props: { bookId: '3' } })
        await flushPromises()
        return wrapper
    }

    beforeEach(() => {
        resetApiMock()
        addError.mockReset()
        desktop.on = false
        apiMock.apiRecipeBookRetrieve.mockResolvedValue(makeRecipeBook({ id: 3, filter: { id: 7, name: 'f', search: '{}' } as any }))
    })

    const listed = async (wrapper: Awaited<ReturnType<typeof mountBook>>) => {
        await wrapper.get('.v-expansion-panel-title').trigger('click')
        return wrapper.findAll('.v-expansion-panel-text .v-list-item').map(i => i.text())
    }

    // a long book is readable while the rest of it is still on the way
    it('shows the first page of entries before the second has arrived', async () => {
        apiMock.apiRecipeBookEntryList.mockImplementation(({ page }: any) => page === 1
            ? Promise.resolve({ results: [entry(1)], count: 2, next: 'more' })
            : new Promise(() => {}))

        const wrapper = await mountBook()

        expect(await listed(wrapper)).toEqual(['Recipe 1'])
    })

    it('keeps the entries already read when a later page fails, and does not go on to the filter', async () => {
        apiMock.apiRecipeBookEntryList.mockImplementation(async ({ page }: any) => {
            if (page === 1) return { results: [entry(1)], count: 2, next: 'more' }
            throw new Error('page 2')
        })

        const wrapper = await mountBook()

        expect(await listed(wrapper)).toEqual(['Recipe 1'])
        expect(apiMock.apiRecipeList).not.toHaveBeenCalled()
        expect(addError).toHaveBeenCalledTimes(1)
    })

    it('keeps the entries and the first page of the filter when the second page of the filter fails', async () => {
        apiMock.apiRecipeBookEntryList.mockResolvedValue({ results: [entry(1)], count: 1, next: null })
        apiMock.apiRecipeList.mockImplementation(async ({ page }: any) => {
            if (page === 1) return { results: [recipe(2)], count: 2, next: 'more' }
            throw new Error('page 2')
        })

        const wrapper = await mountBook()

        expect(await listed(wrapper)).toEqual(['Recipe 1', 'Recipe 2'])
        expect(wrapper.get('[data-test="page-range"]').text()).toBe('1-1 / 2')
    })

    it('lists both pages of entries and then both pages of the filter, a recipe that is in both once', async () => {
        apiMock.apiRecipeBookEntryList.mockImplementation(async ({ page }: any) => page === 1
            ? { results: [entry(1)], count: 2, next: 'more' }
            : { results: [entry(2)], count: 2, next: null })
        apiMock.apiRecipeList.mockImplementation(async ({ page }: any) => page === 1
            ? { results: [recipe(2), recipe(3)], count: 3, next: 'more' }
            : { results: [recipe(4)], count: 3, next: null })

        const wrapper = await mountBook()
        await wrapper.get('.v-expansion-panel-title').trigger('click')

        expect(wrapper.findAll('.v-expansion-panel-text .v-list-item').map(i => i.text())).toEqual(['Recipe 1', 'Recipe 2', 'Recipe 3', 'Recipe 4'])
        expect(wrapper.get('[data-test="page-range"]').text()).toBe('1-1 / 4')
        expect(apiMock.apiRecipeList.mock.calls).toEqual([[{ filter: 7, page: 1, pageSize: 50 }], [{ filter: 7, page: 2, pageSize: 50 }]])
    })

    it('reports entries that cannot be fetched', async () => {
        const failure = new Error('entries')
        apiMock.apiRecipeBookEntryList.mockRejectedValue(failure)

        await mountBook()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, failure)
    })

    it('reports filter recipes that cannot be fetched', async () => {
        const failure = new Error('filter')
        apiMock.apiRecipeBookEntryList.mockResolvedValue({ results: [entry(1)], count: 1, next: null })
        apiMock.apiRecipeList.mockRejectedValue(failure)

        await mountBook()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, failure)
    })
})

describe('BookViewPage loading and Retry', () => {
    const entry = (id: number) => makeRecipeBookEntry({ id, recipeContent: makeRecipeOverview({ id, name: `Recipe ${id}` }) })
    const mountBook = async () => {
        const wrapper = mountPage(BookViewPage, { props: { bookId: '3' } })
        await flushPromises()
        return wrapper
    }

    beforeEach(() => {
        resetApiMock()
        addError.mockReset()
        apiMock.apiRecipeBookRetrieve.mockResolvedValue(makeRecipeBook({ id: 3, name: 'Soups' }))
        apiMock.apiRecipeBookEntryList.mockResolvedValue({ results: [entry(1)], count: 1, next: null })
    })

    it('shows that the book is loading until it is there', async () => {
        apiMock.apiRecipeBookRetrieve.mockReturnValue(new Promise(() => {}))

        const wrapper = await mountBook()

        expect(wrapper.find('.state-block--loading').exists()).toBe(true)
    })

    it('shows that the entries are loading until the first of them is there', async () => {
        apiMock.apiRecipeBookEntryList.mockReturnValue(new Promise(() => {}))

        const wrapper = await mountBook()

        expect(wrapper.find('.state-block--loading').exists()).toBe(true)
    })

    it('offers Retry when the book cannot be read, and reads it again', async () => {
        apiMock.apiRecipeBookRetrieve.mockRejectedValueOnce(new Error('offline'))
        const wrapper = await mountBook()

        await wrapper.get('[data-test="error-state-retry"]').trigger('click')
        await flushPromises()

        expect(wrapper.find('.state-block--error').exists()).toBe(false)
        expect(wrapper.find('.stub-book-entry-card').exists()).toBe(true)
    })

    it('offers Retry when the entries cannot be read, and lists each of them once after it', async () => {
        apiMock.apiRecipeBookEntryList.mockImplementation(async ({ page }: any) => {
            if (page === 1) return { results: [entry(1)], count: 2, next: 'more' }
            throw new Error('page 2')
        })
        const wrapper = await mountBook()
        apiMock.apiRecipeBookEntryList.mockImplementation(async ({ page }: any) => ({ results: [entry(page)], count: 2, next: page === 1 ? 'more' : null }))

        await wrapper.findAll('button').find(b => b.text() === 'Retry')!.trigger('click')
        await flushPromises()
        await wrapper.get('.v-expansion-panel-title').trigger('click')

        expect(wrapper.findAll('.v-expansion-panel-text .v-list-item').map(i => i.text())).toEqual(['Recipe 1', 'Recipe 2'])
        expect(wrapper.findAll('button').some(b => b.text() === 'Retry')).toBe(false)
    })
})
