import { describe, it, expect, beforeEach, vi } from 'vitest'
import { DateTime } from 'luxon'
import { flushPromises } from '@vue/test-utils'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeFood, makeGenericModelReference } from '@/__tests__/factories'
import { mountPage } from '@/__tests__/pages/page-mount-helper'

// the message store can only be created inside a component's setup
const addError = vi.hoisted(() => vi.fn())
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addMessage: vi.fn(), addPreparedMessage: vi.fn()}),
}))

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

const mockRetrieve = vi.fn()
const mockDestroy = vi.fn()
const mockGetDeleteProtecting = vi.fn()
const mockGetDeleteCascading = vi.fn()
const mockGetDeleteNulling = vi.fn()

const mockGenericModel = {
    model: {
        name: 'Food',
        icon: 'fa-solid fa-carrot',
        localizationKey: 'Food',
        disableCreate: false,
        disableDelete: false,
        disableUpdate: false,
        isMerge: true,
        isAdvancedDelete: true,
        editorComponent: null,
    },
    retrieve: mockRetrieve,
    destroy: mockDestroy,
    getDeleteProtecting: mockGetDeleteProtecting,
    getDeleteCascading: mockGetDeleteCascading,
    getDeleteNulling: mockGetDeleteNulling,
    getLabel: (obj: any) => obj?.name ?? '',
}

vi.mock('@/types/Models', async () => {
    const actual = await vi.importActual<any>('@/types/Models')
    return {
        ...actual,
        getGenericModelFromString: () => mockGenericModel,
    }
})

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
        useTitle: () => ref(''),
    }
})

vi.mock('@vueuse/router', async () => {
    const { ref } = await import('vue')
    return {
        useRouteQuery: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

import ModelDeletePage from '@/pages/ModelDeletePage.vue'
import { ErrorMessageType } from '@/stores/MessageStore'
import { ResponseError } from '@/openapi'

describe('ModelDeletePage', () => {
    beforeEach(() => {
        resetApiMock()
        // tooltips are teleported to the body and stay there after a test
        document.body.innerHTML = ''
        mockGenericModel.model.name = 'Food'
        mockGenericModel.model.disableDelete = false
        mockGenericModel.model.isAdvancedDelete = true
        mockGenericModel.model.isMerge = true
        mockRetrieve.mockReset().mockResolvedValue(makeFood({ id: 1, name: 'Butter' }))
        mockDestroy.mockReset().mockResolvedValue(undefined)
        mockGetDeleteProtecting.mockReset().mockResolvedValue({ results: [], count: 0 })
        mockGetDeleteCascading.mockReset().mockResolvedValue({ results: [], count: 0 })
        mockGetDeleteNulling.mockReset().mockResolvedValue({ results: [], count: 0 })
    })

    it('loads the object on mount', async () => {
        mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()
        expect(mockRetrieve).toHaveBeenCalledWith(1)
    })

    it('displays object name after loading', async () => {
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()
        expect(wrapper.text()).toContain('Butter')
    })

    it('loads relationship impact data on mount', async () => {
        mountPage(ModelDeletePage, { props: { model: 'Food', id: '12' } })
        await flushPromises()
        expect(mockGetDeleteProtecting).toHaveBeenCalled()
        expect(mockGetDeleteCascading).toHaveBeenCalled()
        expect(mockGetDeleteNulling).toHaveBeenCalled()
        for (const load of [mockGetDeleteProtecting, mockGetDeleteCascading, mockGetDeleteNulling]) {
            expect(load).toHaveBeenCalledWith({ id: 12, page: 1, pageSize: 50, cache: true })
        }
    })

    // a footer belongs to the page: inside a section it only sticks while that section is on screen, and sits mid-page otherwise
    it('has the paging bar as the page footer, not inside one of its sections', async () => {
        mockGetDeleteCascading.mockResolvedValue({ results: [], count: 30 })
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()

        const bar = wrapper.get('[data-test="pagination-bar"]').element
        expect(bar.closest('.v-container, .v-row, .v-col')).toBeNull()
        expect(wrapper.findAll('[data-test="pagination-bar"]')).toHaveLength(1)
    })

    // the page has no settings panel: the bar has the size, which is the page's own and applies to its lists
    it('has the page size in the paging bar, and a new size reloads the lists from the first page', async () => {
        mockGetDeleteCascading.mockResolvedValue({ results: [], count: 120 })
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()
        mockGetDeleteCascading.mockClear()

        wrapper.findComponent({ name: 'PaginationBar' }).vm.$emit('update:pageSize', 50)
        await flushPromises()

        expect(mockGetDeleteCascading.mock.calls.at(-1)![0]).toMatchObject({ page: 1, pageSize: 50 })
    })

    // one list shows at a time, so there is one paging bar, at the bottom, for whichever it is
    it('pages the list being shown through one bar at the bottom of the lists', async () => {
        mockGetDeleteProtecting.mockResolvedValue({ results: [], count: 30 })
        mockGetDeleteCascading.mockResolvedValue({ results: [], count: 120 })
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()
        const ranges = () => wrapper.findAll('.chrome-bar--bottom [data-test="page-range"]').map(range => range.text())
        expect(wrapper.findAll('[data-test="page-range"]')).toHaveLength(1)
        expect(ranges()[0]).toMatch(/^1-\d+ \/ 30$/)

        await wrapper.findAll('.v-tab')[1].trigger('click')
        await flushPromises()
        expect(ranges()[0]).toMatch(/^1-\d+ \/ 120$/)

        await wrapper.get('[data-test="page-next"]').trigger('click')
        await flushPromises()

        expect(mockGetDeleteCascading.mock.calls.at(-1)![0].page).toBe(2)
    })

    it('shows delete button when no protecting objects', async () => {
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()
        const button = wrapper.find('[data-test="model-delete-button"]')
        expect(button.exists()).toBe(true)
        expect(button.attributes('disabled')).toBeUndefined()
        expect(mockDestroy).not.toHaveBeenCalled()
        await button.trigger('click')
        await flushPromises()
        expect(mockDestroy.mock.calls).toEqual([[1]])
    })

    it('shows merge option for mergeable models', async () => {
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()
        expect(wrapper.text()).toContain('Merge')
        expect(wrapper.find('.stub-model-merge-dialog').exists()).toBe(true)

        mockGenericModel.model.isMerge = false
        const without = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()
        expect(without.find('.stub-model-merge-dialog').exists()).toBe(false)
        expect(without.text()).not.toContain('Merge')
    })

    it('disables the delete button for models with disableDelete', async () => {
        mockGenericModel.model.disableDelete = true
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Space', id: '1' } })
        await flushPromises()

        const btn = wrapper.find('[data-test="model-delete-button"]')
        expect(btn.exists()).toBe(true)
        expect(btn.classes()).toContain('v-btn--disabled')
    })

    it('explains why the delete button is disabled for a disableDelete model', async () => {
        mockGenericModel.model.disableDelete = true
        mountPage(ModelDeletePage, { props: { model: 'Space', id: '1' } })
        await flushPromises()

        // v-tooltip (eager) teleports its content to document.body, outside the wrapper's own tree.
        // The test i18n stub echoes translation keys rather than resolving them.
        expect(document.body.textContent).toContain('DeleteNotSupportedForModel')
        expect(document.body.textContent).not.toContain('DeleteBlockedByRelations')
    })

    it('redirects to the model list after a successful delete when the model has a list route', async () => {
        mockGenericModel.model.name = 'Food'
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()
        const pushSpy = vi.spyOn(wrapper.vm.$router, 'push')
        const backSpy = vi.spyOn(wrapper.vm.$router, 'back')

        await wrapper.find('[data-test="model-delete-button"]').trigger('click')
        await flushPromises()

        expect(pushSpy).toHaveBeenCalledWith({ name: 'ModelListPage', params: { model: 'Food' } })
        expect(backSpy).not.toHaveBeenCalled()
    })

    it('goes back instead of the guarded list route when the model has no list route (e.g. RecipeBook)', async () => {
        mockGenericModel.model.name = 'RecipeBook'
        mockGenericModel.model.isMerge = false
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'RecipeBook', id: '44' } })
        await flushPromises()
        const pushSpy = vi.spyOn(wrapper.vm.$router, 'push')
        const backSpy = vi.spyOn(wrapper.vm.$router, 'back')

        await wrapper.find('[data-test="model-delete-button"]').trigger('click')
        await flushPromises()

        expect(backSpy).toHaveBeenCalled()
        expect(pushSpy).not.toHaveBeenCalledWith({ name: 'ModelListPage', params: { model: 'RecipeBook' } })
    })

    it('explains why the delete button is disabled when blocked by protecting relations', async () => {
        mockGetDeleteProtecting.mockResolvedValue({ results: [makeGenericModelReference()], count: 1 })
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()

        expect(document.body.textContent).toContain('DeleteBlockedByRelations')
        expect(document.body.textContent).not.toContain('DeleteNotSupportedForModel')
        expect(wrapper.get('[data-test="model-delete-button"]').classes()).toContain('v-btn--disabled')
    })


    it('does not load delete-relationships for non-advanced-delete models', async () => {
        // Space/User/Group/FoodInheritField have no apiXProtectingList endpoints;
        // calling them throws "this.api[...] is not a function" on mount.
        mockGenericModel.model.isAdvancedDelete = false
        mountPage(ModelDeletePage, { props: { model: 'Space', id: '1' } })
        await flushPromises()

        expect(mockGetDeleteProtecting).not.toHaveBeenCalled()
        expect(mockGetDeleteCascading).not.toHaveBeenCalled()
        expect(mockGetDeleteNulling).not.toHaveBeenCalled()
    })

    it('shows a not-found state (no delete form) when the object does not exist (404)', async () => {
        mockRetrieve.mockReset().mockRejectedValue(new ResponseError({ status: 404 } as Response))
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '999999' } })
        await flushPromises()

        expect(wrapper.find('[data-test="model-not-found"]').exists()).toBe(true)
        // the delete scaffold must NOT render for a phantom object
        expect(wrapper.find('[data-test="model-delete-button"]').exists()).toBe(false)
    })

    // delete-no-name: name-less models (e.g. an unnamed ShoppingList) produced a dangling
    // colon ("Delete Shopping List: "). Fall back to "#id · created date" so the object is
    // always identifiable.
    it('falls back to "#id · created date" when the object has no human label', async () => {
        const created = new Date('2026-06-01T12:00:00Z')
        mockRetrieve.mockReset().mockResolvedValue({ id: 5, createdAt: created })
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'ShoppingList', id: '5' } })
        await flushPromises()

        const expectedDate = DateTime.fromJSDate(created).toLocaleString(DateTime.DATE_MED)
        expect(wrapper.text()).toContain(`#5 · ${expectedDate}`)
    })

    it('falls back to just "#id" when there is no label and no created date', async () => {
        mockRetrieve.mockReset().mockResolvedValue({ id: 7 })
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'ShoppingList', id: '7' } })
        await flushPromises()

        expect(wrapper.text()).toContain('#7')
    })

    it('still shows the human label when present (no fallback)', async () => {
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()
        expect(wrapper.text()).toContain('Butter')
        expect(wrapper.text()).not.toContain('#1')
    })

    // delete-relations-table-mobile-overflow: a related object's Name is truncated so the
    // compact table fits a phone; clicking the name expands it to the full wrapped text.
    it('truncates a relation name and expands it (wraps) on click', async () => {
        mockGetDeleteProtecting.mockReset().mockResolvedValue({
            results: [{ id: 9, model: 'MealPlan', name: 'A very long related object name that overflows' }],
            count: 1,
        })
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()

        const nameCell = wrapper.find('[data-test="relation-name"]')
        expect(nameCell.exists()).toBe(true)
        expect(nameCell.classes()).not.toContain('relation-name--expanded')

        await nameCell.trigger('click')
        await flushPromises()
        expect(nameCell.classes()).toContain('relation-name--expanded')
    })
})

describe('ModelDeletePage failures and related links', () => {
    beforeEach(() => {
        resetApiMock()
        document.body.innerHTML = ''
        mockGenericModel.model.name = 'Food'
        mockGenericModel.model.disableDelete = false
        mockGenericModel.model.isAdvancedDelete = true
        mockGenericModel.model.isMerge = true
        mockRetrieve.mockReset().mockResolvedValue(makeFood({ id: 1, name: 'Butter' }))
        mockDestroy.mockReset().mockResolvedValue(undefined)
        mockGetDeleteProtecting.mockReset().mockResolvedValue({ results: [], count: 0 })
        mockGetDeleteCascading.mockReset().mockResolvedValue({ results: [], count: 0 })
        mockGetDeleteNulling.mockReset().mockResolvedValue({ results: [], count: 0 })
    })

    it('shows an error, not "not found", and no delete form when the object cannot be fetched', async () => {
        mockRetrieve.mockReset().mockRejectedValue(new ResponseError({ status: 500 } as Response))
        addError.mockReset()
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()

        const block = wrapper.get('[data-test="model-not-found"]')
        expect(block.classes()).toContain('state-block--error')
        expect(block.classes()).not.toContain('state-block--notfound')
        expect(wrapper.find('[data-test="model-delete-button"]').exists()).toBe(false)
        expect(addError).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, expect.anything())
    })

    it('reports a delete that fails and stays on the page', async () => {
        const failure = new Error('refused')
        mockDestroy.mockRejectedValue(failure)
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()
        addError.mockReset()
        const pushSpy = vi.spyOn(wrapper.vm.$router, 'push')
        const backSpy = vi.spyOn(wrapper.vm.$router, 'back')

        await wrapper.get('[data-test="model-delete-button"]').trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.DELETE_ERROR, failure)
        expect(pushSpy).not.toHaveBeenCalled()
        expect(backSpy).not.toHaveBeenCalled()
        expect(wrapper.get('[data-test="model-delete-button"]').classes()).not.toContain('v-btn--loading')
    })

    it('links a related object that has its own delete page to that page', async () => {
        mockGetDeleteProtecting.mockResolvedValue({ results: [{ model: 'Recipe', id: 9, name: 'Soup' }], count: 1 })
        const wrapper = mountPage(ModelDeletePage, { props: { model: 'Food', id: '1' } })
        await flushPromises()

        const links = wrapper.findAll('tbody a')
        expect(links.map(a => a.attributes('href'))).toEqual(['/delete/Recipe/9'])
        expect(links[0].attributes('target')).toBe('_blank')
    })
})
