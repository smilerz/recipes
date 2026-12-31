/**
 * Deleting a related object from the table of an object's delete page asks first, naming the related object it is about to delete
 * (not the object of the page), and only a yes deletes it.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises} from '@vue/test-utils'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeFood} from '@/__tests__/factories'
import {mountPage} from '@/__tests__/pages/page-mount-helper'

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

const retrieve = vi.fn()
const destroy = vi.fn()
const getProtecting = vi.fn()
const getCascading = vi.fn()
const getNulling = vi.fn()
// the page is about a food (advanced delete: it lists what depends on it); the related recipe can be deleted from that list directly
const pageModel = genericModelFor('Food', true)
const relatedModel = genericModelFor('Recipe', false)
function genericModelFor(name: string, isAdvancedDelete: boolean) {
    return {
        model: {name, icon: 'fa-solid fa-carrot', localizationKey: name, disableCreate: false, disableDelete: false, disableUpdate: false, isMerge: false, isAdvancedDelete, editorComponent: null},
        retrieve, destroy,
        getDeleteProtecting: getProtecting,
        getDeleteCascading: getCascading,
        getDeleteNulling: getNulling,
        getLabel: (obj: any) => obj?.name ?? '',
    }
}
vi.mock('@/types/Models', async () => ({...(await vi.importActual<any>('@/types/Models')), getGenericModelFromString: (name: string) => name === 'Recipe' ? relatedModel : pageModel}))
vi.mock('@vueuse/core', async () => {
    const {ref} = await import('vue')
    return {useStorage: (_key: string, defaultValue: any) => ref(defaultValue), useTitle: () => ref('')}
})
vi.mock('@vueuse/router', async () => {
    const {ref} = await import('vue')
    return {useRouteQuery: (_key: string, defaultValue: any) => ref(defaultValue)}
})

import ModelDeletePage from '@/pages/ModelDeletePage.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

const open = vi.fn()
const ConfirmStub = defineComponent({setup(_, {expose}) { expose({open}); return () => h('div') }})

async function mountWithOneRelatedRecipe() {
    const wrapper = mountPage(ModelDeletePage, {props: {model: 'Food', id: '1'}, global: {stubs: {ActionConfirmDialog: ConfirmStub}}})
    await flushPromises()
    return wrapper
}

describe('ModelDeletePage deleting a related object', () => {
    beforeEach(() => {
        resetApiMock()
        open.mockReset()
        retrieve.mockReset().mockResolvedValue(makeFood({id: 1, name: 'Butter'}))
        destroy.mockReset().mockResolvedValue(undefined)
        getProtecting.mockReset().mockResolvedValue({results: [{model: 'Recipe', id: 7, name: 'Soup'}], count: 1})
        getCascading.mockReset().mockResolvedValue({results: [], count: 0})
        getNulling.mockReset().mockResolvedValue({results: [], count: 0})
    })

    it('asks about the related object, and deletes it on a yes', async () => {
        open.mockResolvedValueOnce(true)
        const wrapper = await mountWithOneRelatedRecipe()

        await wrapper.get('tbody button[class*="v-btn--icon"]').trigger('click')
        await flushPromises()

        expect(open).toHaveBeenCalledWith(expect.objectContaining({entries: [{text: 'Soup', subtext: 'Recipe'}], confirmColor: 'error'}))
        expect(destroy).toHaveBeenCalledWith(7)
    })

    it('leaves it when the answer is no', async () => {
        open.mockResolvedValueOnce(false)
        const wrapper = await mountWithOneRelatedRecipe()

        await wrapper.get('tbody button[class*="v-btn--icon"]').trigger('click')
        await flushPromises()

        expect(open).toHaveBeenCalledTimes(1)
        expect(destroy).not.toHaveBeenCalled()
    })

    it('reports a delete of the related object that fails, and keeps the lists as they are', async () => {
        const failure = new Error('refused')
        destroy.mockRejectedValue(failure)
        open.mockResolvedValueOnce(true)
        const wrapper = await mountWithOneRelatedRecipe()
        addError.mockReset()
        getProtecting.mockClear()

        await wrapper.get('tbody button[class*="v-btn--icon"]').trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.DELETE_ERROR, failure)
        expect(getProtecting).not.toHaveBeenCalled()
        expect(wrapper.get('tbody').text()).toContain('Soup')
    })

    // the three lists on the page (what blocks the delete, what goes with it, what loses its link) delete a related object the same way
    it.each([['what goes with it', getCascading], ['what loses its link', getNulling]])('does the same for %s', async (_name, source) => {
        getProtecting.mockResolvedValue({results: [], count: 0})
        source.mockResolvedValue({results: [{model: 'Recipe', id: 8, name: 'Stew'}], count: 1})
        open.mockResolvedValueOnce(true)
        const wrapper = await mountWithOneRelatedRecipe()

        await wrapper.get('tbody button[class*="v-btn--icon"]').trigger('click')
        await flushPromises()

        expect(open).toHaveBeenCalledWith(expect.objectContaining({entries: [{text: 'Stew', subtext: 'Recipe'}]}))
        expect(destroy).toHaveBeenCalledWith(8)
    })

    // the backend names the related objects by their model, including the link tables Django makes for many-to-many fields,
    // and those have no translation
    it('shows a readable name for a related model that has no translation', async () => {
        getProtecting.mockResolvedValue({results: [{model: 'Step_ingredients', id: 3, name: 'Step_ingredients object (3)'}], count: 1})
        const wrapper = await mountWithOneRelatedRecipe()

        const modelCell = wrapper.get('tbody td')
        expect(modelCell.text()).toBe('Step ingredients')
    })
})

