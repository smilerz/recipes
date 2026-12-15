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
    useMessageStore: () => ({addError: vi.fn()}),
}))

// jsdom is narrower than the md breakpoint; let a test choose the layout
const { desktop } = vi.hoisted(() => ({ desktop: { on: false } }))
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

describe('BookViewPage', () => {
    beforeEach(() => {
        resetApiMock()
    })

    function mountBookPage(bookId = '1') {
        return mountPage(BookViewPage, {
            props: { bookId },
        })
    }

    it('mounts without error', async () => {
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

    it('displays book name', async () => {
        apiMock.apiRecipeBookRetrieve.mockResolvedValue(makeRecipeBook({ name: 'Holiday Recipes' }))
        apiMock.apiRecipeBookEntryList.mockResolvedValue({ results: [], count: 0, next: null })

        const wrapper = mountBookPage()
        await flushPromises()

        expect(wrapper.text()).toContain('Holiday Recipes')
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
