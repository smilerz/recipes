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
        useUrlSearchParams: () => urlParams.value,
    }
})

const printQuery = vi.hoisted(() => ({on: false}))
const urlParams = vi.hoisted(() => ({value: {} as Record<string, string>}))
vi.mock('@vueuse/router', async () => {
    const { ref } = await import('vue')
    return {useRouteQuery: (name: string) => ref(name === 'print' && printQuery.on)}
})

import RecipeViewPage from '@/pages/RecipeViewPage.vue'
import { ErrorMessageType, useMessageStore } from '@/stores/MessageStore'
import { useUserPreferenceStore } from '@/stores/UserPreferenceStore'

describe('RecipeViewPage', () => {
    beforeEach(() => {
        resetApiMock()
        vi.useFakeTimers()
        printQuery.on = false
        urlParams.value = {}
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
        expect(apiMock.apiRecipeRetrieve.mock.calls).toStrictEqual([[{ id: '5' }]])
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

    // the sign-in state is set before the recipe arrives, which is when the page reads it
    function mountSignedIn(id: string) {
        const wrapper = mountRecipePage(id)
        useUserPreferenceStore((wrapper.vm as any).$pinia).isAuthenticated = true
        return wrapper
    }

    it('logs one view of the recipe asked for when signed in', async () => {
        // the loaded recipe has another id, so the log shows which of the two it took
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 99 }))
        apiMock.apiViewLogCreate.mockResolvedValue({})

        mountSignedIn('3')
        await flushPromises()

        expect(apiMock.apiViewLogCreate.mock.calls).toStrictEqual([[{ viewLog: { recipe: 3 } }]])
    })

    it('sends the share code of a share link with the request', async () => {
        urlParams.value = { share: 'abc-123' }
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 4 }))

        mountRecipePage('4')
        await flushPromises()

        expect(apiMock.apiRecipeRetrieve.mock.calls).toStrictEqual([[{ id: '4', share: 'abc-123' }]])
        expect(apiMock.apiViewLogCreate).not.toHaveBeenCalled()
    })

    it('sends the share code and logs the view for a signed-in user on a share link', async () => {
        urlParams.value = { share: 'abc-123' }
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 4 }))
        apiMock.apiViewLogCreate.mockResolvedValue({})

        mountSignedIn('4')
        await flushPromises()

        expect(apiMock.apiRecipeRetrieve.mock.calls).toStrictEqual([[{ id: '4', share: 'abc-123' }]])
        expect(apiMock.apiViewLogCreate.mock.calls).toStrictEqual([[{ viewLog: { recipe: 4 } }]])
    })

    it('loads and logs the other recipe when the id changes', async () => {
        const first = makeRecipe({ id: 1, name: 'Cookies' })
        const second = makeRecipe({ id: 2, name: 'Bread' })
        apiMock.apiRecipeRetrieve.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
        apiMock.apiViewLogCreate.mockResolvedValue({})
        const wrapper = mountPage(RecipeViewPage, {
            props: { id: '1' },
            global: { stubs: { RecipeView: { name: 'RecipeView', props: ['modelValue'], template: '<div/>' } } },
        })
        useUserPreferenceStore((wrapper.vm as any).$pinia).isAuthenticated = true
        await flushPromises()
        const shown = () => wrapper.findComponent({ name: 'RecipeView' }).props('modelValue')
        expect(shown()).toEqual(first)

        await wrapper.setProps({ id: '2' })
        await flushPromises()

        expect(apiMock.apiRecipeRetrieve.mock.calls).toStrictEqual([[{ id: '1' }], [{ id: '2' }]])
        expect(shown()).toEqual(second)
        expect(apiMock.apiViewLogCreate.mock.calls).toStrictEqual([[{ viewLog: { recipe: 1 } }], [{ viewLog: { recipe: 2 } }]])
    })

    it('shows an error state when the server cannot be reached', async () => {
        const failure = new Error('offline')
        apiMock.apiRecipeRetrieve.mockRejectedValue(failure)
        const wrapper = mountRecipePage('7')
        const addError = vi.spyOn(useMessageStore((wrapper.vm as any).$pinia), 'addError')

        await flushPromises()

        expect(wrapper.get('[data-test="recipe-not-found"]').classes()).toContain('state-block--error')
        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
    })

    it('ignores a late answer, or failure, for a recipe left before it arrived', async () => {
        let answer!: (r: unknown) => void
        let fail!: (e: unknown) => void
        const second = makeRecipe({ id: 2, name: 'Bread' })
        apiMock.apiRecipeRetrieve
            .mockReturnValueOnce(new Promise(resolve => answer = resolve))
            .mockReturnValueOnce(new Promise((_, reject) => fail = reject))
            .mockResolvedValue(second)
        const wrapper = mountPage(RecipeViewPage, {
            props: { id: '1' },
            global: { stubs: { RecipeView: { name: 'RecipeView', props: ['modelValue'], template: '<div/>' } } },
        })
        await wrapper.setProps({ id: '3' })
        await wrapper.setProps({ id: '2' })
        await flushPromises()

        answer(makeRecipe({ id: 1, name: 'Cookies' }))
        fail({ response: { status: 404 } })
        await flushPromises()

        expect(wrapper.find('[data-test="recipe-not-found"]').exists()).toBe(false)
        expect(wrapper.findComponent({ name: 'RecipeView' }).props('modelValue')).toEqual(second)
    })

    // a refused recipe used to leave the skeleton up for good
    it('shows an error state for a recipe that is refused', async () => {
        apiMock.apiRecipeRetrieve.mockRejectedValue({ response: { status: 403 } })
        const wrapper = mountSignedIn('7')
        await flushPromises()

        expect(wrapper.get('[data-test="recipe-not-found"]').classes()).toContain('state-block--error')
        expect(wrapper.find('.stub-recipe-view').exists()).toBe(false)
    })

    it('loads the recipe on Retry after a failure', async () => {
        const recipe = makeRecipe({ id: 7, name: 'Soup' })
        apiMock.apiRecipeRetrieve.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(recipe)
        apiMock.apiViewLogCreate.mockResolvedValue({})
        const wrapper = mountPage(RecipeViewPage, {
            props: { id: '7' },
            global: { stubs: { RecipeView: { name: 'RecipeView', props: ['modelValue'], template: '<div class="stub-recipe-view"/>' } } },
        })
        await flushPromises()

        await wrapper.get('[data-test="recipe-retry"]').trigger('click')
        await flushPromises()

        expect(wrapper.find('[data-test="recipe-not-found"]').exists()).toBe(false)
        expect(wrapper.findComponent({ name: 'RecipeView' }).props('modelValue')).toEqual(recipe)
    })

    // someone reading through a share link is refused the log; that is no failure of the page
    it('keeps quiet when the view cannot be logged', async () => {
        const refused = Promise.reject({ response: { status: 400 } })
        const caught = vi.spyOn(refused, 'catch')
        refused.then(undefined, () => {})
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 7 }))
        apiMock.apiViewLogCreate.mockReturnValue(refused)
        mountSignedIn('7')
        await flushPromises()

        expect(caught).toHaveBeenCalledTimes(1)
    })

    it('shows an error state and reports the error when the server fails', async () => {
        const failure = { response: { status: 500 } }
        apiMock.apiRecipeRetrieve.mockRejectedValue(failure)
        const wrapper = mountSignedIn('7')
        const addError = vi.spyOn(useMessageStore((wrapper.vm as any).$pinia), 'addError')

        await flushPromises()

        const block = wrapper.get('[data-test="recipe-not-found"]')
        expect(block.classes()).toContain('state-block--error')
        expect(wrapper.find('.stub-recipe-view').exists()).toBe(false)
        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        expect(apiMock.apiViewLogCreate).not.toHaveBeenCalled()
    })
})
