/**
 * The editors with something of their own to do around setting up: what they load before, what they work out after, and when it is all done again.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {defineComponent} from 'vue'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeSpace, makeUser, makeUserPreference} from '@/__tests__/factories'
import {createTestRouter} from '@/__tests__/testRouter'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))
const addError = vi.fn()
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addMessage: vi.fn(), addPreparedMessage: vi.fn()}),
}))

import InviteLinkEditor from '@/components/model_editors/InviteLinkEditor.vue'
import SupermarketEditor from '@/components/model_editors/SupermarketEditor.vue'
import UserSpaceEditor from '@/components/model_editors/UserSpaceEditor.vue'
import AiProviderEditor from '@/components/model_editors/AiProviderEditor.vue'

const EditorBaseStub = defineComponent({name: 'ModelEditorBase', emits: ['save'], template: '<div><button class="save" @click="$emit(\'save\')" /><slot /></div>'})
const stub = (name: string) => ({name, props: ['modelValue', 'items', 'model', 'label'], template: '<div/>'})

let wrapper: any

async function mountEditor(editor: any, props: Record<string, unknown> = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const preferences = useUserPreferenceStore()
    preferences.userSettings = makeUserPreference({user: makeUser({isSuperuser: true})}) as any
    preferences.activeSpace = makeSpace({id: 2}) as any
    preferences.loadUserSpaces = vi.fn() as any
    wrapper = mount(editor, {
        props,
        global: {
            plugins: [pinia, createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), createTestRouter()],
            stubs: {ModelEditorBase: EditorBaseStub, ModelSelect: stub('ModelSelect'), DateInput: stub('DateInput'), BtnCopy: stub('BtnCopy'), VueDraggable: true, ModelEditDialog: true},
        },
    })
    await flushPromises()
    return {wrapper, preferences, vm: wrapper.vm as any}
}

const groups = [{id: 1, name: 'guest'}]

beforeEach(() => {
    resetApiMock()
    addError.mockReset()
    ;(apiMock as any).apiGroupList = vi.fn().mockResolvedValue(groups)
    ;(apiMock as any).apiSupermarketCategoryList = vi.fn().mockResolvedValue({count: 1, results: [{id: 9, name: 'Dairy'}]})
})
afterEach(() => wrapper.unmount())

describe.each([
    ['InviteLink', InviteLinkEditor],
    ['Supermarket', SupermarketEditor],
    ['UserSpace', UserSpaceEditor],
    ['AiProvider', AiProviderEditor],
])('%sEditor given another item', (_name, editor) => {
    it('sets itself up with that one', async () => {
        const {vm} = await mountEditor(editor, {item: {id: 1, categoryToSupermarket: []}})

        await wrapper.setProps({item: {id: 5, categoryToSupermarket: []}})
        await flushPromises()

        expect(vm.editingObj.id).toBe(5)
    })
})

describe('InviteLinkEditor loading its roles', () => {
    it('sets nothing up and says so when they cannot be read', async () => {
        const failure = new Error('offline')
        ;(apiMock as any).apiGroupList.mockRejectedValue(failure)

        const {vm} = await mountEditor(InviteLinkEditor, {item: {id: 1}})

        expect(vm.editingObj).toEqual({})
        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
    })

    it('applies the item defaults to nothing of a new link, which has its own start', async () => {
        const {vm} = await mountEditor(InviteLinkEditor, {itemDefaults: {email: 'x@example.com'}})

        expect(vm.editingObj.group).toEqual(groups[0])
        expect(vm.editingObj.email).toBeUndefined()
    })
})

describe('SupermarketEditor setting up', () => {
    it('shows the categories the supermarket has, and offers the others', async () => {
        const {vm} = await mountEditor(SupermarketEditor, {item: {id: 1, categoryToSupermarket: []}})

        expect(vm.availableCategories.map((r: any) => r.category.id)).toEqual([9])
    })

    it('says so when the categories cannot be read', async () => {
        const failure = new Error('offline')
        ;(apiMock as any).apiSupermarketCategoryList.mockRejectedValue(failure)

        const {vm} = await mountEditor(SupermarketEditor, {item: {id: 1, categoryToSupermarket: []}})

        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
        expect(vm.editingObj).toEqual({})
    })
})

describe('UserSpaceEditor setting up', () => {
    it('does not wait for the roles to show the membership', async () => {
        ;(apiMock as any).apiGroupList.mockReturnValue(new Promise(() => {}))

        const {vm} = await mountEditor(UserSpaceEditor, {item: {id: 1}})

        expect(vm.editingObj.id).toBe(1)
    })

    it('shows the membership and says so when the roles cannot be read', async () => {
        const failure = new Error('offline')
        ;(apiMock as any).apiGroupList.mockRejectedValue(failure)

        const {vm} = await mountEditor(UserSpaceEditor, {item: {id: 1}})

        expect(vm.editingObj.id).toBe(1)
        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
    })

    it('offers the roles it read, and reloads the memberships after a save', async () => {
        ;(apiMock as any).apiUserSpaceUpdate.mockResolvedValue({id: 1})
        const {preferences} = await mountEditor(UserSpaceEditor, {item: {id: 1}})

        expect(wrapper.findAllComponents({name: 'ModelSelect'})[0].props('items')).toEqual(groups)
        await wrapper.get('.save').trigger('click')
        await flushPromises()

        expect(preferences.loadUserSpaces).toHaveBeenCalledTimes(1)
    })
})
