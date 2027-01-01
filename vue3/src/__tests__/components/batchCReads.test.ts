/**
 * Loading, failure with Retry, and "only the newest answer counts" on the screens of batch C of the request layer. Each describe is one screen;
 * what else the screen does is covered in its own test file.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {type Component, defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeMealPlan, makeRecipeOverview, makeUserPreference} from '@/__tests__/factories'
import {createTestRouter} from '@/__tests__/testRouter'
import {mountPage} from '@/__tests__/pages/page-mount-helper'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))
const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addMessage: vi.fn(), addPreparedMessage: vi.fn()}),
}))

import RecipePlannedChip from '@/components/display/RecipePlannedChip.vue'
import ModelEditDialog from '@/components/dialogs/ModelEditDialog.vue'
import DeleteAffectedList from '@/components/display/DeleteAffectedList.vue'
import PantryBookingDialog from '@/components/dialogs/PantryBookingDialog.vue'
import InventoryEntryTable from '@/components/display/InventoryEntryTable.vue'
import UseUpDialog from '@/components/dialogs/UseUpDialog.vue'
import UserFileField from '@/components/inputs/UserFileField.vue'
import GlobalSearchDialog from '@/components/inputs/GlobalSearchDialog.vue'
import PropertyEditorPage from '@/pages/PropertyEditorPage.vue'
import RecipeShareDialog from '@/components/dialogs/RecipeShareDialog.vue'
import EditRecipeBooksDialog from '@/components/dialogs/EditRecipeBooksDialog.vue'
import InventoryEntryLogTable from '@/components/tables/InventoryEntryLogTable.vue'
import ApiSettings from '@/components/settings/ApiSettings.vue'

const api = apiMock as any
const down = () => new Error('down')

/** a promise the test settles when it wants the answer to arrive */
function deferred<T = any>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>(yes => { resolve = yes })
    return {promise, resolve}
}

const slot = {setup: (_: unknown, {slots}: any) => () => h('div', slots.default?.())}
const Shell = defineComponent({inheritAttrs: false, setup: (_, {slots}) => () => h('div', [slots.toolbar?.(), slots.default?.(), slots.actions?.()])})

const mounted: {unmount: () => void}[] = []

function show(component: Component, props: Record<string, any> = {}, stubs: Record<string, any> = {}) {
    const preferences: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') store.userSettings = makeUserPreference({}) as any
    }
    const pinia = createPinia()
    pinia.use(preferences)
    setActivePinia(pinia)
    const wrapper = mount(component as any, {
        props,
        global: {
            plugins: [pinia, createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), createTestRouter()],
            stubs: {ModelSelect: true, ModelEditDialog: true, ClosableHelpAlert: true, VClosableCardTitle: true, ...stubs},
        },
    })
    mounted.push(wrapper)
    return wrapper
}

/** the Retry button of a failure */
const retry = (w: any) => w.findAll('button').find((b: any) => b.text() === 'Retry')

beforeEach(() => {
    resetApiMock()
    addError.mockReset()
})
afterEach(() => {
    mounted.splice(0).forEach(w => w.unmount())
    window.history.replaceState({}, '', '/')
})

describe('RecipePlannedChip reading', () => {
    const plan = (id: number) => makeMealPlan({id, fromDate: new Date(2026, 10, 25, 12), recipe: makeRecipeOverview({id: 7})})
    const chip = () => show(RecipePlannedChip, {recipe: makeRecipeOverview({id: 7})}, {VMenu: slot})

    it('stays, with its open add dialog, while the plan is read again', async () => {
        api.apiMealPlanList = vi.fn().mockResolvedValueOnce({results: [plan(1)]}).mockReturnValue(deferred().promise)
        const w = chip()
        await flushPromises()

        w.findComponent(ModelEditDialog).vm.$emit('create')
        await flushPromises()

        expect(w.find('[data-test="recipe-planned"]').exists()).toBe(true)
    })

    it('does not show the plan of the recipe before while the next one is read', async () => {
        api.apiMealPlanList = vi.fn().mockResolvedValueOnce({results: [plan(1)]}).mockReturnValue(deferred().promise)
        const w = chip()
        await flushPromises()

        await w.setProps({recipe: makeRecipeOverview({id: 8})})

        expect(w.find('[data-test="recipe-planned"]').exists()).toBe(false)
    })

    it('reports a plan that is not found, as nothing on the screen says so', async () => {
        const gone = {response: {status: 404}}
        api.apiMealPlanList = vi.fn().mockRejectedValue(gone)
        chip()
        await flushPromises()

        expect(addError).toHaveBeenCalledWith('FETCH_ERROR', gone)
    })
})

describe('DeleteAffectedList reading', () => {
    const page = (name: string) => ({results: [{id: 1, model: 'MealPlan', name}], count: 1})
    beforeEach(() => {
        api.apiFoodProtectingList = vi.fn().mockResolvedValue(page('Soup'))
        api.apiFoodCascadingList = vi.fn().mockResolvedValue({results: [], count: 0})
        api.apiFoodNullingList = vi.fn().mockResolvedValue({results: [], count: 0})
    })

    it('says which list could not be read and reads it again on Retry', async () => {
        api.apiFoodProtectingList.mockRejectedValueOnce(down())
        const w = show(DeleteAffectedList, {model: 'Food', itemId: 2})
        await flushPromises()

        await retry(w)!.trigger('click')
        await flushPromises()

        expect(w.text()).toContain('Soup')
    })

    it('reads again when it is given another item', async () => {
        const w = show(DeleteAffectedList, {model: 'Food', itemId: 2})
        await flushPromises()
        api.apiFoodProtectingList.mockResolvedValue(page('Bread'))

        await w.setProps({itemId: 3})
        await flushPromises()

        expect(w.text()).toContain('Bread')
        expect(w.text()).not.toContain('Soup')
    })
})

describe('PantryBookingDialog reading', () => {
    const lot = {id: 7, food: {id: 1, name: 'Peas'}, unit: null, amount: 3, inventoryLocation: {id: 1, name: 'Freezer'}, expires: undefined, subLocation: ''}

    it('shows a lot that could not be read as a failure with Retry, not as an empty form', async () => {
        api.apiInventoryEntryList.mockResolvedValue({results: []})
        api.apiInventoryEntryRetrieve.mockRejectedValueOnce(down()).mockResolvedValue(lot)
        const w = show(PantryBookingDialog, {modelValue: true, bookingMode: 'edit', inventoryEntryId: 7}, {DialogShell: Shell, InventoryEntryFormFields: {template: '<div class="fields"/>'}})
        await flushPromises()

        expect(w.find('.fields').exists()).toBe(false)
        await retry(w)!.trigger('click')
        await flushPromises()

        expect(w.find('.fields').exists()).toBe(true)
        expect((w.vm as any).food?.name).toBe('Peas')
    })

    it('offers the add form again after a lot could not be read', async () => {
        api.apiInventoryEntryList.mockResolvedValue({results: []})
        api.apiInventoryEntryRetrieve.mockRejectedValue(down())
        const w = show(PantryBookingDialog, {modelValue: true, bookingMode: 'edit', inventoryEntryId: 7}, {DialogShell: Shell, InventoryEntryFormFields: {template: '<div class="fields"/>'}})
        await flushPromises()

        await w.setProps({modelValue: false})
        await w.setProps({modelValue: true, bookingMode: 'add', inventoryEntryId: undefined})
        await flushPromises()

        expect(w.find('.fields').exists()).toBe(true)
    })
})

describe('PantryBookingDialog saving a lot that is not there', () => {
    it('cannot be saved while the lot could not be read', async () => {
        api.apiInventoryEntryList.mockResolvedValue({results: []})
        api.apiInventoryEntryRetrieve.mockRejectedValue(down())
        const w = show(PantryBookingDialog, {modelValue: true, bookingMode: 'edit', inventoryEntryId: 7}, {DialogShell: Shell, InventoryEntryFormFields: true})
        await flushPromises()

        const save = w.findAll('button').find(b => b.text() === 'Save')!
        expect(save.attributes('disabled')).toBeDefined()
    })
})

describe('InventoryEntryTable reading', () => {
    const lot = (name: string) => ({id: name.length, amount: 1, unit: null, food: {id: 1, name}, inventoryLocation: {id: 1, name: 'Shelf'}, expires: null})
    const table = () => show(InventoryEntryTable, {query: ''}, {PantryBookingDialog: true, InventoryEntryLogDialog: true})

    it('keeps the answer of the newest search when an older one arrives later', async () => {
        const first = deferred()
        api.apiInventoryEntryList.mockReturnValueOnce(first.promise).mockResolvedValue({results: [lot('Rice')], count: 1})
        const w = table()
        await w.setProps({query: 'ri'})
        await flushPromises()

        first.resolve({results: [lot('Flour')], count: 1})
        await flushPromises()

        expect(w.text()).toContain('Rice')
        expect(w.text()).not.toContain('Flour')
    })

    it('shows a failed load with Retry, not as an empty pantry', async () => {
        api.apiInventoryEntryList.mockRejectedValueOnce(down()).mockResolvedValue({results: [lot('Rice')], count: 1})
        const w = table()
        await flushPromises()

        expect(w.find('[data-test="pantry-empty"]').exists()).toBe(false)
        await retry(w)!.trigger('click')
        await flushPromises()

        expect(w.text()).toContain('Rice')
    })
})

describe('UseUpDialog reading', () => {
    const group = (name: string, id: number) => ({food: {id, name}, unit: null, amount: 1})
    const dialog = () => show(UseUpDialog, {}, {DialogShell: Shell, ActionConfirmDialog: true})

    beforeEach(() => api.apiCookLogList.mockResolvedValue({results: []}))

    it('keeps the rows of the newest open when an older answer arrives later', async () => {
        const first = deferred()
        api.apiInventoryEntryGroupedList = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue({results: [group('Rice', 2)], count: 1})
        const w = dialog()
        void (w.vm as any).open()
        await flushPromises()
        void (w.vm as any).open()
        await flushPromises()

        first.resolve({results: [group('Flour', 3)], count: 1})
        await flushPromises()

        expect((w.vm as any).rows.map((r: any) => r.food.name)).toEqual(['Rice'])
    })

    it('shows a pantry that could not be read with Retry, not as an empty one', async () => {
        api.apiInventoryEntryGroupedList = vi.fn().mockRejectedValueOnce(down()).mockResolvedValue({results: [group('Rice', 2)], count: 1})
        const w = dialog()
        void (w.vm as any).open()
        await flushPromises()

        await retry(w)!.trigger('click')
        await flushPromises()

        expect((w.vm as any).rows.map((r: any) => r.food.name)).toEqual(['Rice'])
    })
})

describe('UserFileField reading', () => {
    it('keeps the files of the newest search when an older answer arrives later', async () => {
        const first = deferred()
        api.apiUserFileList.mockReturnValueOnce(first.promise).mockResolvedValue({results: [{id: 2, name: 'newest'}], count: 1})
        const w = show(UserFileField, {}, {DialogShell: Shell, ImageEditor: true})
        void (w.vm as any).loadItems({page: 1, itemsPerPage: 25})
        void (w.vm as any).loadItems({page: 1, itemsPerPage: 25})
        await flushPromises()

        first.resolve({results: [{id: 1, name: 'older'}], count: 1})
        await flushPromises()

        expect((w.vm as any).userFiles.map((f: any) => f.name)).toEqual(['newest'])
    })
})

describe('GlobalSearchDialog server results', () => {
    afterEach(() => vi.useRealTimers())

    it('does not list the server results of the text typed before', async () => {
        vi.useFakeTimers()
        api.apiRecipeFlatList = vi.fn().mockResolvedValue([])
        api.apiRecipeList = vi.fn().mockResolvedValue({results: [{id: 5, name: 'Leek pie'}]})
        // without the footer, whose link to the advanced search needs a route this router does not have
        const w = show(GlobalSearchDialog, {}, {DialogShell: defineComponent({inheritAttrs: false, setup: (_, {slots}) => () => h('div', [slots.default?.()])})})
        ;(w.vm as any).searchQuery = 'leek'
        await vi.advanceTimersByTimeAsync(2000)
        expect(w.text()).toContain('Leek pie')

        ;(w.vm as any).searchQuery = 'curry'
        await flushPromises()

        expect(w.text()).not.toContain('Leek pie')
    })
})

describe('PropertyEditorPage reading', () => {
    const recipe = (id: number, food: string) => ({id, name: food, steps: [{ingredients: [{id, food: {id, name: food, properties: []}}]}]})
    const page = () => {
        window.history.replaceState({}, '', '/?recipe=3')
        const w = mountPage(PropertyEditorPage, {global: {stubs: {ModelSelect: true, ModelEditDialog: true, FdcSearchDialog: true}}})
        mounted.push(w)
        return w
    }
    beforeEach(() => api.apiPropertyTypeList = vi.fn().mockResolvedValue({results: []}))

    it('says a recipe could not be read and reads it again on Retry', async () => {
        api.apiRecipeRetrieve.mockRejectedValueOnce(down()).mockResolvedValue(recipe(3, 'Butter'))
        const w = page()
        await flushPromises()

        await retry(w)!.trigger('click')
        await flushPromises()

        expect(w.text()).toContain('Butter')
    })

    it('says the property types could not be read and reads them again on Retry', async () => {
        api.apiPropertyTypeList.mockRejectedValueOnce(down()).mockResolvedValue({results: [{id: 1, name: 'Protein'}]})
        api.apiRecipeRetrieve.mockResolvedValue(recipe(3, 'Butter'))
        const w = page()
        await flushPromises()

        await retry(w)!.trigger('click')
        await flushPromises()

        expect(w.text()).toContain('Protein')
        expect(w.text()).toContain('Butter')
    })

    it('reads the property types again when one is created after they could not be read', async () => {
        api.apiPropertyTypeList.mockRejectedValueOnce(down()).mockResolvedValue({results: [{id: 1, name: 'Protein'}, {id: 2, name: 'Fat'}]})
        api.apiRecipeRetrieve.mockResolvedValue(recipe(3, 'Butter'))
        const w = page()
        await flushPromises()

        ;(w.vm as any).addPropertyType({id: 2, name: 'Fat'})
        await flushPromises()

        expect(w.text()).toContain('Protein')
    })

    it('keeps the recipe picked last when an older one answers later', async () => {
        const first = deferred()
        api.apiRecipeRetrieve.mockReturnValueOnce(first.promise).mockResolvedValue(recipe(4, 'Rice'))
        const w = page()
        await flushPromises()
        ;(w.vm as any).recipe = {id: 4}
        ;(w.vm as any).recipeSelected()
        await flushPromises()

        first.resolve(recipe(3, 'Butter'))
        await flushPromises()

        expect(w.text()).toContain('Rice')
        expect(w.text()).not.toContain('Butter')
    })
})

describe('PropertyEditorPage changing the recipe', () => {
    const recipe = (id: number, food: string) => ({id, name: food, steps: [{ingredients: [{id, food: {id, name: food, properties: []}}]}]})
    const page = () => {
        window.history.replaceState({}, '', '/?recipe=3')
        const w = mountPage(PropertyEditorPage, {global: {stubs: {ModelSelect: true, ModelEditDialog: true, FdcSearchDialog: true}}})
        mounted.push(w)
        return w
    }
    beforeEach(() => api.apiPropertyTypeList = vi.fn().mockResolvedValue({results: []}))

    it('does not show the foods of the recipe before while the next one is read', async () => {
        api.apiRecipeRetrieve.mockResolvedValueOnce(recipe(3, 'Butter')).mockReturnValue(deferred().promise)
        const w = page()
        await flushPromises()
        expect(w.text()).toContain('Butter')

        ;(w.vm as any).recipe = {id: 4}
        ;(w.vm as any).recipeSelected()
        await flushPromises()

        expect(w.text()).not.toContain('Butter')
    })

    it('drops the failure when the recipe picker is cleared', async () => {
        api.apiRecipeRetrieve.mockRejectedValue(down())
        const w = page()
        await flushPromises()

        ;(w.vm as any).recipe = undefined
        ;(w.vm as any).recipeSelected()
        await flushPromises()

        expect(retry(w)).toBeUndefined()
    })
})

describe('RecipeShareDialog link', () => {
    it('does not show the link of the recipe before', async () => {
        api.apiShareLinkRetrieve = vi.fn().mockResolvedValueOnce({link: 'https://t.test/one'}).mockReturnValue(deferred().promise)
        const w = show(RecipeShareDialog, {recipe: {id: 7, name: 'Soup'}, modelValue: false}, {DialogShell: Shell, BtnCopy: true})
        await w.setProps({modelValue: true})
        await flushPromises()
        await w.setProps({modelValue: false})

        await w.setProps({recipe: {id: 8, name: 'Pie'}, modelValue: true})

        expect((w.find('input').element as HTMLInputElement).value).toBe('')
        expect(w.find('input').attributes('readonly')).toBeDefined()
    })
})

describe('RecipeShareDialog sharing', () => {
    afterEach(() => { delete (navigator as any).share })

    it('cannot share before there is a link', async () => {
        Object.defineProperty(navigator, 'share', {value: vi.fn(), configurable: true})
        api.apiShareLinkRetrieve = vi.fn().mockReturnValue(deferred().promise)
        const w = show(RecipeShareDialog, {recipe: {id: 7, name: 'Soup'}, modelValue: false}, {DialogShell: Shell, BtnCopy: true})
        await w.setProps({modelValue: true})
        await flushPromises()

        const share = w.findAll('button').find(b => b.text() === 'Share')!
        expect(share.attributes('disabled')).toBeDefined()
    })
})

describe('EditRecipeBooksDialog reading', () => {
    const entry = {id: 1, book: 10, recipe: 7, bookContent: {id: 10, name: 'Favourites'}}
    const dialog = () => show(EditRecipeBooksDialog, {recipe: {id: 7}, modelValue: true}, {DialogShell: Shell})

    it('says the books could not be read and reads them again on Retry', async () => {
        api.apiRecipeBookEntryList.mockRejectedValueOnce(down()).mockResolvedValue({results: [entry]})
        const w = dialog()
        await flushPromises()

        await retry(w)!.trigger('click')
        await flushPromises()

        expect(w.text()).toContain('Favourites')
    })

    it('reads the books again when one is added after they could not be read', async () => {
        api.apiRecipeBookEntryList.mockRejectedValueOnce(down()).mockResolvedValue({results: [entry]})
        api.apiRecipeBookEntryCreate = vi.fn().mockResolvedValue({id: 2, book: 3, recipe: 7, bookContent: {id: 3, name: 'Dinners'}})
        const w = show(EditRecipeBooksDialog, {recipe: {id: 7}, modelValue: true}, {
            DialogShell: Shell,
            ModelSelect: {emits: ['update:modelValue'], template: '<div><button class="pick" @click="$emit(\'update:modelValue\', {id: 3})"/><slot name="append"/></div>'},
        })
        await flushPromises()

        await w.find('.pick').trigger('click')
        await w.find('[data-testid="add-book"]').trigger('click')
        await flushPromises()

        expect(w.text()).toContain('Favourites')
    })
})

describe('InventoryEntryLogTable reading', () => {
    const log = (food: string) => ({id: 1, bookingType: 'add', createdAt: new Date(2026, 11, 20), oldAmount: 0, newAmount: 2,
        oldInventoryLocation: {id: 1, name: 'Pantry'}, newInventoryLocation: {id: 1, name: food}, entry: {food: {name: food}}})
    const table = () => show(InventoryEntryLogTable, {}, {PaginationBar: true})

    it('keeps the newest page when an older answer arrives later', async () => {
        const first = deferred()
        api.apiInventoryLogList = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue({count: 1, results: [log('Rum')]})
        const w = table()
        await w.setProps({updateTrigger: true})
        await flushPromises()

        first.resolve({count: 1, results: [log('Gin')]})
        await flushPromises()

        expect(w.text()).toContain('Rum')
        expect(w.text()).not.toContain('Gin')
    })

    it('says the log could not be read and reads it again on Retry', async () => {
        api.apiInventoryLogList = vi.fn().mockRejectedValueOnce(down()).mockResolvedValue({count: 1, results: [log('Rum')]})
        const w = table()
        await flushPromises()

        await retry(w)!.trigger('click')
        await flushPromises()

        expect(w.text()).toContain('Rum')
    })
})

describe('ApiSettings reading', () => {
    it('says the tokens could not be read and reads them again on Retry', async () => {
        api.apiAccessTokenList.mockRejectedValueOnce(down()).mockResolvedValue([{id: 1, scope: 'read write', token: ['tda', '1'].join('_'), created: new Date(), expires: new Date(2030, 0, 1)}])
        const w = show(ApiSettings, {}, {DatabaseLinkCol: true, ApiTokenHelpDialog: true, LinkTokenDetails: true})
        await flushPromises()

        await retry(w)!.trigger('click')
        await flushPromises()

        expect(w.text()).toContain('tda_1')
    })
})

describe('DeleteAffectedList a later page that fails', () => {
    it('keeps one title above the rows of before', async () => {
        api.apiFoodProtectingList = vi.fn().mockResolvedValueOnce({results: [{id: 1, model: 'MealPlan', name: 'Soup'}], count: 99}).mockRejectedValue(down())
        api.apiFoodCascadingList = vi.fn().mockResolvedValue({results: [], count: 0})
        api.apiFoodNullingList = vi.fn().mockResolvedValue({results: [], count: 0})
        const w = show(DeleteAffectedList, {model: 'Food', itemId: 2})
        await flushPromises()

        w.findComponent({name: 'PaginationBar'}).vm.$emit('update:page', 2)
        await flushPromises()

        expect(retry(w)).toBeDefined()
        expect(w.find('.text-body-medium.px-4').exists()).toBe(false)
    })
})
