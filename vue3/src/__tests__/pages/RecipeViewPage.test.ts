import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeRecipe } from '@/__tests__/factories'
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
        useTitle: () => ref(''),
        useUrlSearchParams: () => ({}),
    }
})

const printQuery = vi.hoisted(() => ({on: false}))
vi.mock('@vueuse/router', async () => {
    const { ref } = await import('vue')
    return {useRouteQuery: (name: string) => ref(name === 'print' && printQuery.on)}
})

import RecipeViewPage from '@/pages/RecipeViewPage.vue'
import { useMessageStore } from '@/stores/MessageStore'

describe('RecipeViewPage', () => {
    beforeEach(() => {
        resetApiMock()
        vi.useFakeTimers()
        printQuery.on = false
        vi.mocked(window.print).mockClear()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    function mountRecipePage(id = '1') {
        return mountPage(RecipeViewPage, {
            props: { id },
        })
    }

    it('mounts without error', async () => {
        const recipe = makeRecipe({ id: 1, name: 'Cookies' })
        apiMock.apiRecipeRetrieve.mockResolvedValue(recipe)
        apiMock.apiViewLogCreate.mockResolvedValue({})

        const wrapper = mountPage(RecipeViewPage, {
            props: { id: '1' },
            global: { stubs: { RecipeView: { name: 'RecipeView', props: ['modelValue'], template: '<div class="stub-recipe-view"/>' } } },
        })
        await flushPromises()

        expect(wrapper.findComponent({ name: 'RecipeView' }).props('modelValue')).toEqual(recipe)
        expect(wrapper.find('[data-test="recipe-not-found"]').exists()).toBe(false)
    })

    it('calls apiRecipeRetrieve with the prop id', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 5 }))
        apiMock.apiViewLogCreate.mockResolvedValue({})

        mountRecipePage('5')
        await flushPromises()

        expect(apiMock.apiRecipeRetrieve).toHaveBeenCalledWith(
            expect.objectContaining({ id: '5' })
        )
    })

    it('does not create a view log when not authenticated', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 3 }))
        apiMock.apiViewLogCreate.mockResolvedValue({})

        mountRecipePage('3')
        await flushPromises()

        expect(apiMock.apiViewLogCreate).not.toHaveBeenCalled()
    })

    it.each([true, false])('prints the loaded recipe only in print mode (%s)', async (printMode) => {
        printQuery.on = printMode
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ name: 'Pasta' }))
        apiMock.apiViewLogCreate.mockResolvedValue({})

        mountRecipePage()
        await flushPromises()
        await vi.advanceTimersByTimeAsync(500)

        expect(window.print).toHaveBeenCalledTimes(printMode ? 1 : 0)
    })

    it('shows a not-found state instead of an endless skeleton when the recipe 404s', async () => {
        apiMock.apiRecipeRetrieve.mockRejectedValue({ response: { status: 404 } })

        const wrapper = mountRecipePage('999999')
        await flushPromises()

        // the not-found block is shown, and the recipe-view (which renders the
        // perpetual skeleton) is not
        expect(wrapper.find('[data-test="recipe-not-found"]').exists()).toBe(true)
        expect(wrapper.find('.stub-recipe-view').exists()).toBe(false)
    })

    it('does not queue a redundant NOT_FOUND toast on a 404 - the not-found card already communicates it permanently, and a transient toast blocks the recovery button on mobile', async () => {
        apiMock.apiRecipeRetrieve.mockRejectedValue({ response: { status: 404 } })

        const wrapper = mountRecipePage('999999')
        await flushPromises()

        const messageStore = useMessageStore((wrapper.vm as any).$pinia)
        expect(messageStore.snackbarQueue).toEqual([])
    })
})
