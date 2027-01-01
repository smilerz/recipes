/**
 * The supermarket editor's category tab: which categories are on offer, and what adding and removing one asks the server for.
 * Loading every page and the order of the saves are in SupermarketEditorPaging.test.ts.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {defineComponent} from 'vue'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {createTestRouter} from '@/__tests__/testRouter'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))
const addError = vi.fn()
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addMessage: vi.fn(), addPreparedMessage: vi.fn()}),
}))

import SupermarketEditor from '@/components/model_editors/SupermarketEditor.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

const EditorBaseStub = defineComponent({template: '<div><slot name="toolbar" /><slot name="body" /></div>'})
const slotted = {template: '<div><slot /></div>'}

const category = (id: number, name: string) => ({id, name})
const relation = (id: number, categoryId: number, name: string, order: number) => ({id, supermarket: 6, category: category(categoryId, name), order})
const CATEGORIES = [category(1, 'Dairy'), category(2, 'Bakery'), category(3, 'Frozen')]

const mounted: {unmount: () => void}[] = []

async function mountEditor() {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(SupermarketEditor, {
        props: {item: {id: 6, name: 'Corner shop', categoryToSupermarket: [relation(41, 2, 'Bakery', 0)]} as any},
        global: {
            plugins: [pinia, createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), createTestRouter()],
            stubs: {
                ModelEditorBase: EditorBaseStub, VTabsWindow: slotted, VTabsWindowItem: slotted, ModelEditDialog: true,
                VueDraggable: slotted,
            },
        },
    })
    mounted.push(wrapper)
    await flushPromises()
    return wrapper
}

type Wrapper = Awaited<ReturnType<typeof mountEditor>>

// the two columns: on offer, then chosen
const column = (w: Wrapper, index: number) => w.findAll('.v-col')[index]!
const names = (w: Wrapper, index: number) => column(w, index).findAll('.v-list-item').map(i => i.text()).filter(t => !t.includes('New_Supermarket_Category'))
const press = (w: Wrapper, index: number, name: string) =>
    column(w, index).findAll('.v-list-item').find(i => i.text().startsWith(name))!.get('.v-btn').trigger('click')

beforeEach(() => {
    resetApiMock()
    addError.mockReset()
    apiMock.apiSupermarketCategoryList!.mockResolvedValue({count: 3, results: CATEGORIES})
    apiMock.apiSupermarketCategoryRelationUpdate!.mockResolvedValue({})
})
afterEach(() => mounted.splice(0).forEach(w => w.unmount()))

describe('SupermarketEditor categories of an existing supermarket', () => {
    it('lists the chosen ones with their order, and offers only the others', async () => {
        const w = await mountEditor()

        expect(names(w, 0)).toEqual(['Dairy', 'Frozen'])
        expect(names(w, 1)).toEqual(['Bakery 0'])
    })

    it('saves an added category after the last one, for this supermarket', async () => {
        const w = await mountEditor()
        apiMock.apiSupermarketCategoryRelationCreate = vi.fn().mockResolvedValue(relation(42, 3, 'Frozen', 1))

        await press(w, 0, 'Frozen')
        await flushPromises()

        expect(apiMock.apiSupermarketCategoryRelationCreate.mock.calls).toEqual([[{supermarketCategoryRelation: {supermarket: 6, category: category(3, 'Frozen'), order: 1}}]])
        expect(names(w, 1)).toEqual(['Bakery 0', 'Frozen 1'])
        expect(names(w, 0)).toEqual(['Dairy'])
    })

    // the two buttons are only an icon, so the name is all that a screen reader or a hover has
    it('draws and names the buttons that add and remove a category', async () => {
        const w = await mountEditor()

        for (const [index, item, name, glyph] of [[0, 'Frozen', 'Add', 'fa-plus'], [1, 'Bakery', 'Remove', 'fa-minus']] as const) {
            const button = column(w, index).findAll('.v-list-item').find(i => i.text().startsWith(item))!.get('.v-btn')
            expect(button.attributes('aria-label')).toBe(name)
            expect(button.attributes('title')).toBe(name)
            expect(button.find(`.v-icon.${glyph}`).exists()).toBe(true)
        }
    })

    it('says so and keeps the lists when adding fails', async () => {
        const w = await mountEditor()
        const failure = new Error('no')
        apiMock.apiSupermarketCategoryRelationCreate = vi.fn().mockRejectedValue(failure)

        await press(w, 0, 'Frozen')
        await flushPromises()

        expect(addError.mock.calls).toEqual([[ErrorMessageType.CREATE_ERROR, failure]])
        expect(names(w, 1)).toEqual(['Bakery 0'])
        expect(names(w, 0)).toEqual(['Dairy', 'Frozen'])
    })

    it('deletes a removed category and offers it again', async () => {
        const w = await mountEditor()
        apiMock.apiSupermarketCategoryRelationDestroy!.mockResolvedValue(undefined)

        await press(w, 1, 'Bakery')
        await flushPromises()

        expect(apiMock.apiSupermarketCategoryRelationDestroy!.mock.calls).toEqual([[{id: 41}]])
        expect(names(w, 1)).toEqual([])
        expect(names(w, 0)).toEqual(['Dairy', 'Bakery', 'Frozen'])
    })
})

// as the server sends it: the client turns category_to_supermarket into categoryToSupermarket, which a hand-written mock never shows
describe('SupermarketEditor reading a supermarket from the server', () => {
    afterEach(() => vi.unstubAllGlobals())

    it('shows its categories from the payload the server sends', async () => {
        const {ApiApi} = await vi.importActual<typeof import('@/openapi')>('@/openapi')
        const fetch = vi.fn(async () => new Response(JSON.stringify({
            id: 6, name: 'Corner shop', shopping_lists: [], open_data_slug: null,
            category_to_supermarket: [{id: 41, supermarket: 6, order: 0, category: {id: 2, name: 'Bakery'}}],
        }), {status: 200, headers: {'Content-Type': 'application/json'}}))
        vi.stubGlobal('fetch', fetch)
        apiMock.apiSupermarketRetrieve!.mockImplementation((request: any) => new ApiApi().apiSupermarketRetrieve(request))
        const pinia = createPinia()
        setActivePinia(pinia)

        const w = mount(SupermarketEditor, {
            props: {itemId: 6},
            global: {
                plugins: [pinia, createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), createTestRouter()],
                stubs: {ModelEditorBase: EditorBaseStub, VTabsWindow: slotted, VTabsWindowItem: slotted, ModelEditDialog: true, VueDraggable: slotted},
            },
        })
        mounted.push(w)
        await flushPromises()

        expect(fetch).toHaveBeenCalledTimes(1)
        expect(names(w, 1)).toEqual(['Bakery 0'])
        expect(names(w, 0)).toEqual(['Dairy', 'Frozen'])
    })
})
