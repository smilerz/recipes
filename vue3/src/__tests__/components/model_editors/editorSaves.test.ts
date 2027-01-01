/**
 * The editors that have no test of their own: what is typed reaches the object that is saved, an existing object is updated and a new one
 * is created.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {defineComponent} from 'vue'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeSpace, makeUser, makeUserPreference} from '@/__tests__/factories'
import {createTestRouter} from '@/__tests__/testRouter'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError: vi.fn(), addMessage: vi.fn(), addPreparedMessage: vi.fn()}),
}))
// the hierarchy editor reaches HelpView -> @/i18n.ts, which needs a Vite plugin that is not loaded here
vi.mock('@/components/inputs/HierarchyEditor.vue', () => ({default: {template: '<div/>'}}))

import AccessTokenEditor from '@/components/model_editors/AccessTokenEditor.vue'
import AiProviderEditor from '@/components/model_editors/AiProviderEditor.vue'
import AutomationEditor from '@/components/model_editors/AutomationEditor.vue'
import ConnectorConfigEditor from '@/components/model_editors/ConnectorConfigEditor.vue'
import CookLogEditor from '@/components/model_editors/CookLogEditor.vue'
import FoodEditor from '@/components/model_editors/FoodEditor.vue'
import KeywordEditor from '@/components/model_editors/KeywordEditor.vue'
import MealTypeEditor from '@/components/model_editors/MealTypeEditor.vue'
import PropertyEditor from '@/components/model_editors/PropertyEditor.vue'
import PropertyTypeEditor from '@/components/model_editors/PropertyTypeEditor.vue'
import ShoppingListEditor from '@/components/model_editors/ShoppingListEditor.vue'
import StorageEditor from '@/components/model_editors/StorageEditor.vue'
import SupermarketCategoryEditor from '@/components/model_editors/SupermarketCategoryEditor.vue'
import SyncEditor from '@/components/model_editors/SyncEditor.vue'
import UnitConversionEditor from '@/components/model_editors/UnitConversionEditor.vue'
import UnitEditor from '@/components/model_editors/UnitEditor.vue'
import UserFileEditor from '@/components/model_editors/UserFileEditor.vue'

const EditorBaseStub = defineComponent({
    name: 'ModelEditorBase',
    emits: ['save'],
    template: '<div><button class="save" @click="$emit(\'save\')" /><slot name="toolbar" /><slot name="body"><slot /></slot></div>',
})
const stub = (name: string) => ({name, props: ['modelValue', 'model', 'label'], emits: ['update:modelValue'], template: '<div/>'})

const mounted: {unmount: () => void}[] = []

async function mountEditor(editor: any, item?: Record<string, unknown>, superuser = false) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const preferences = useUserPreferenceStore()
    preferences.userSettings = makeUserPreference({user: makeUser({isSuperuser: superuser})}) as any
    preferences.activeSpace = makeSpace({id: 2}) as any
    const wrapper = mount(editor, {
        props: item ? {item} : {},
        global: {
            plugins: [pinia, createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), createTestRouter()],
            stubs: {
                ModelEditorBase: EditorBaseStub, ModelSelect: stub('ModelSelect'), BaseUnitSelect: stub('BaseUnitSelect'),
                AccessTokenScopeSelect: stub('AccessTokenScopeSelect'), DateInput: stub('DateInput'), BtnCopy: stub('BtnCopy'),
            },
        },
    })
    mounted.push(wrapper)
    await flushPromises()
    return wrapper
}

type Wrapper = Awaited<ReturnType<typeof mountEditor>>

/** types into the text field or text area with that label */
const type = (label: string, value: string) => async (w: Wrapper) => {
    const field = [...w.findAllComponents({name: 'VTextField'}), ...w.findAllComponents({name: 'VTextarea'})].find(f => f.props('label') === label)!
    await field.find('input, textarea').setValue(value)
}
const pick = (component: string, value: unknown) => async (w: Wrapper) => {
    w.findAllComponents({name: component})[0]!.vm.$emit('update:modelValue', value)
}

async function save(w: Wrapper) {
    await w.find('.save').trigger('click')
    await flushPromises()
}

// editor, model, what the user changes, the field it must land in
const EDITORS: [string, any, (w: Wrapper) => Promise<void>, Record<string, unknown>][] = [
    ['AccessToken', AccessTokenEditor, pick('AccessTokenScopeSelect', 'read'), {scope: 'read'}],
    ['AiProvider', AiProviderEditor, type('APIKey', 'sk-1'), {apiKey: 'sk-1'}],
    ['Automation', AutomationEditor, type('Parameter 2', 'tbsp'), {param2: 'tbsp'}],
    ['ConnectorConfig', ConnectorConfigEditor, type('Url', 'http://ha'), {url: 'http://ha'}],
    ['CookLog', CookLogEditor, type('Comment', 'good'), {comment: 'good'}],
    ['Keyword', KeywordEditor, type('Name', 'vegan'), {name: 'vegan'}],
    ['MealType', MealTypeEditor, type('Name', 'Brunch'), {name: 'Brunch'}],
    ['Property', PropertyEditor, pick('VNumberInput', 25), {propertyAmount: 25}],
    ['PropertyType', PropertyTypeEditor, type('Unit', 'kcal'), {unit: 'kcal'}],
    ['ShoppingList', ShoppingListEditor, type('Description', 'weekly'), {description: 'weekly'}],
    ['Storage', StorageEditor, type('Path', '/recipes'), {path: '/recipes'}],
    ['SupermarketCategory', SupermarketCategoryEditor, type('Name', 'Dairy'), {name: 'Dairy'}],
    ['Sync', SyncEditor, type('Path', '/inbox'), {path: '/inbox'}],
    ['UnitConversion', UnitConversionEditor, pick('VNumberInput', 3), {baseAmount: 3}],
    ['Unit', UnitEditor, type('Plural', 'cups'), {pluralName: 'cups'}],
]

const lower = (model: string) => model.charAt(0).toLowerCase() + model.slice(1)

beforeEach(() => resetApiMock())
afterEach(() => {
    mounted.splice(0).forEach(w => w.unmount())
    vi.unstubAllGlobals()
})

describe.each(EDITORS)('%sEditor', (model, editor, change, changed) => {
    const update = () => (apiMock as any)[`api${model}Update`]

    it('updates the object it was given with what was changed', async () => {
        const w = await mountEditor(editor, {id: 3, name: 'Before'})
        update().mockImplementation(async (request: any) => request[lower(model)])

        await change(w)
        await save(w)

        expect(update().mock.calls).toEqual([[{id: 3, [lower(model)]: expect.objectContaining({id: 3, ...changed})}]])
    })
})

// a cooking log is only ever written by cooking, so it has no create
describe.each(EDITORS.filter(([model]) => model !== 'CookLog'))('new %s', (model, editor, change, changed) => {
    it('is created from what was entered', async () => {
        const create = (apiMock as any)[`api${model}Create`]
        const w = await mountEditor(editor)
        create.mockImplementation(async (request: any) => ({...request[lower(model)], id: 30}))

        await change(w)
        await save(w)

        expect(create.mock.calls).toEqual([[{[lower(model)]: expect.objectContaining(changed)}]])
    })
})

describe('what an editor starts a new object with', () => {
    const editing = (w: Wrapper) => (w.vm as any).editingObj

    it('gives an access token read and write access for a year', async () => {
        const year = new Date().getFullYear()
        const w = await mountEditor(AccessTokenEditor)

        expect(editing(w).scope).toBe('read write')
        expect([year + 1, year + 2]).toContain(editing(w).expires.getFullYear())
        expect(editing(w).expires.getTime() - Date.now()).toBeGreaterThan(364 * 86_400_000)
        expect(editing(w).expires.getTime() - Date.now()).toBeLessThanOrEqual(367 * 86_400_000)
    })

    it('puts an automation first', async () => {
        expect(editing(await mountEditor(AutomationEditor)).order).toBe(0)
    })

    it('puts an AI provider in the space, with its credits logged', async () => {
        const w = await mountEditor(AiProviderEditor)

        expect(editing(w).space).toBe(2)
        expect(editing(w).logCreditCost).toBe(true)
    })
})

describe('AiProviderEditor for a superuser', () => {
    const global = (w: Wrapper) => w.findAllComponents({name: 'VCheckbox'}).find(c => c.props('label') === 'Global')

    it('offers the global settings to a superuser only', async () => {
        expect(global(await mountEditor(AiProviderEditor))).toBeUndefined()
        expect(global(await mountEditor(AiProviderEditor, undefined, true))).toBeDefined()
    })

    it('takes a global provider out of the space and puts it back', async () => {
        const w = await mountEditor(AiProviderEditor, {id: 3, name: 'P', space: 2}, true)

        await global(w)!.find('input').setValue(true)
        expect((w.vm as any).editingObj.space).toBeUndefined()

        await global(w)!.find('input').setValue(false)
        expect((w.vm as any).editingObj.space).toBe(2)
    })

    it('shows an existing provider without a space as global', async () => {
        const w = await mountEditor(AiProviderEditor, {id: 3, name: 'P'}, true)

        expect(global(w)!.props('modelValue')).toBe(true)
    })
})

describe('StorageEditor fields', () => {
    const labels = (w: Wrapper) => w.findAllComponents({name: 'VTextField'}).map(f => f.props('label')).filter(l => l !== 'Type')

    it.each([
        ['LOCAL', ['Name', 'Path']],
        ['NEXTCLOUD', ['Name', 'Username', 'Password', 'Url', 'Path']],
    ])('asks a %s storage for %s', async (method, expected) => {
        expect(labels(await mountEditor(StorageEditor, {id: 3, name: 'S', method}))).toEqual(expected)
    })

    it('asks a DB storage for an access token, not for a password or an address', async () => {
        const shown = labels(await mountEditor(StorageEditor, {id: 3, name: 'S', method: 'DB'}))

        expect(shown).toContain('Access_Token')
        expect(shown).not.toContain('Password')
        expect(shown).not.toContain('Url')
    })
})

describe('CookLogEditor rating', () => {
    it.each([[4, 4], [undefined, null]])('keeps a rating of %s as %s', async (picked, stored) => {
        const w = await mountEditor(CookLogEditor, {id: 3, rating: 2})

        w.findComponent({name: 'VRating'}).vm.$emit('update:modelValue', picked)

        expect((w.vm as any).editingObj.rating).toBe(stored)
    })
})

describe('UnitConversionEditor with a field the caller holds fixed', () => {
    it('does not let the food be changed', async () => {
        const wrapper = mount(UnitConversionEditor, {
            props: {item: {id: 3} as any, disabledFields: ['food']},
            global: {
                plugins: [createPinia(), createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), createTestRouter()],
                stubs: {ModelEditorBase: EditorBaseStub, ModelSelect: stub('ModelSelect')},
            },
        })
        mounted.push(wrapper)
        await flushPromises()

        const pickers = wrapper.findAllComponents({name: 'ModelSelect'})
        const disabled = pickers.map(p => p.attributes('disabled') !== undefined && p.attributes('disabled') !== 'false')
        expect(disabled).toEqual([true, false, false])
    })
})

// the file goes over its own multipart request, not through ApiApi
describe('UserFileEditor', () => {
    const answer = () => vi.fn().mockResolvedValue({ok: true, json: async () => ({id: 31, name: 'Saved', file_size_kb: 5})})

    it.each([
        ['a new file', undefined, 'POST', /api\/user-file\/$/, 'create'],
        ['an existing file', {id: 3, name: 'Old'}, 'PUT', /api\/user-file\/3\/$/, 'save'],
    ])('sends %s with %s', async (_name, item, method, url, event) => {
        const fetch = answer()
        vi.stubGlobal('fetch', fetch)
        const w = await mountEditor(UserFileEditor, item)

        await type('Name', 'Menu card')(w)
        await save(w)

        expect(fetch).toHaveBeenCalledTimes(1)
        expect(fetch.mock.calls[0]![0]).toMatch(url)
        expect(fetch.mock.calls[0]![1].method).toBe(method)
        expect(fetch.mock.calls[0]![1].body.get('name')).toBe('Menu card')
        expect(w.emitted(event)).toEqual([[expect.objectContaining({id: 31, name: 'Saved', fileSizeKb: 5})]])
    })

    it('takes the name of the chosen file when none was typed, and sends the file', async () => {
        const fetch = answer()
        vi.stubGlobal('fetch', fetch)
        const w = await mountEditor(UserFileEditor)
        const file = new File(['x'], 'card.pdf')

        await pick('VFileUpload', file)(w)
        await flushPromises()
        expect((w.vm as any).editingObj.name).toBe('card.pdf')
        await save(w)

        expect((fetch.mock.calls[0]![1].body.get('file') as File).name).toBe('card.pdf')
    })

    it('keeps a typed name when a file is chosen', async () => {
        const w = await mountEditor(UserFileEditor, {id: 3, name: 'Old'})

        await pick('VFileUpload', new File(['x'], 'card.pdf'))(w)

        expect((w.vm as any).editingObj.name).toBe('Old')
    })

    it('keeps the unsaved mark when the upload is refused', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ok: false, status: 400}))
        const w = await mountEditor(UserFileEditor, {id: 3, name: 'Old'})

        await type('Name', 'Menu card')(w)
        await save(w)

        expect(w.findComponent(EditorBaseStub).attributes('is-changed')).toBe('true')
    })

    it('does not send the file a second time while it is under way', async () => {
        const fetch = vi.fn().mockReturnValue(new Promise(() => {}))
        vi.stubGlobal('fetch', fetch)
        const w = await mountEditor(UserFileEditor, {id: 3, name: 'Old'})

        await save(w)
        await save(w)

        expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('names its preview', async () => {
        const w = await mountEditor(UserFileEditor, {id: 3, name: 'Menu card', preview: '/m.png'})

        expect(w.findComponent({name: 'VImg'}).props('alt')).toBe('Menu card')
    })
})

describe('FoodEditor FDC refresh', () => {
    it('does not go on when the save before it is refused: what was typed is not overwritten', async () => {
        ;(apiMock as any).apiFoodUpdate.mockRejectedValue(new Error('invalid'))
        const fdc = vi.fn().mockResolvedValue({id: 3})
        ;(apiMock as any).apiFoodFdcCreate = fdc
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const pinia = createPinia()
        setActivePinia(pinia)
        useUserPreferenceStore().userSettings = makeUserPreference({user: makeUser()}) as any
        const wrapper = mount(FoodEditor, {
            props: {item: {id: 3, name: 'Butter', fdcId: 12} as any},
            global: {
                plugins: [pinia, createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), createTestRouter()],
                stubs: {
                    ModelEditorBase: EditorBaseStub, ModelSelect: true, UserFileField: true, PropertiesEditor: true, FdcSearchDialog: true,
                    ExpiryPresetDialog: true, VTabsWindow: {template: '<div><slot /></div>'}, VTabsWindowItem: {template: '<div><slot /></div>'},
                },
            },
        })
        mounted.push(wrapper)
        await flushPromises()

        await wrapper.find('[title="Refresh"]').trigger('click')
        await flushPromises()

        expect((apiMock as any).apiFoodUpdate).toHaveBeenCalledTimes(1)
        expect(fdc).not.toHaveBeenCalled()
    })
})

describe('FoodEditor saving twice', () => {
    it('writes the unit conversions once while the food is still being saved', async () => {
        ;(apiMock as any).apiFoodUpdate.mockReturnValue(new Promise(() => {}))
        const create = vi.fn().mockResolvedValue({id: 1})
        ;(apiMock as any).apiUnitConversionCreate = create
        const pinia = createPinia()
        setActivePinia(pinia)
        useUserPreferenceStore().userSettings = makeUserPreference({user: makeUser()}) as any
        const wrapper = mount(FoodEditor, {
            props: {item: {id: 3, name: 'Butter'} as any},
            global: {
                plugins: [pinia, createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), createTestRouter()],
                stubs: {ModelEditorBase: EditorBaseStub, ModelSelect: true, UserFileField: true, PropertiesEditor: true, FdcSearchDialog: true, ExpiryPresetDialog: true},
            },
        })
        mounted.push(wrapper)
        await flushPromises()
        ;(wrapper.vm as any).unitConversions = [{baseAmount: 1}]

        await wrapper.find('button.save').trigger('click')
        await wrapper.find('button.save').trigger('click')
        await flushPromises()

        expect((apiMock as any).apiFoodUpdate).toHaveBeenCalledTimes(1)
        expect(create).toHaveBeenCalledTimes(1)
    })
})
