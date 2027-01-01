import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type PiniaPlugin } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeRecipe, makeStep, makeIngredient, makeUserPreference } from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

const { addErrorMock } = vi.hoisted(() => ({ addErrorMock: vi.fn() }))
vi.mock('@/stores/MessageStore', async (importOriginal) => {
    const actual = await importOriginal<any>()
    return {
        ...actual,
        useMessageStore: () => ({
            addError: addErrorMock,
            addPreparedMessage: vi.fn(),
            addMessage: vi.fn(),
            deleteAllMessages: vi.fn(),
            messages: [],
            snackbarQueue: [],
        }),
    }
})

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({ value: false }),
}))

import { ErrorMessageType } from '@/stores/MessageStore'
import ScalableNumberInput from '@/components/inputs/ScalableNumberInput.vue'
import DialogShell from '@/components/dialogs/DialogShell.vue'
import AddToShoppingDialog from '@/components/dialogs/AddToShoppingDialog.vue'
import RecipeShoppingPreview from '@/components/display/RecipeShoppingPreview.vue'

describe('AddToShoppingDialog', () => {
    // dialogs are teleported into the body; a left-over one would be found by the next test
    beforeEach(() => { document.body.innerHTML = '' })
    beforeEach(() => {
        resetApiMock()
        apiMock.apiRecipeRetrieve = vi.fn()
        apiMock.apiRecipeRelatedList = vi.fn()
    })

    function mountDialog(recipe = makeRecipe({ id: 1, name: 'Cookies', servings: 4 }), extraProps: Record<string, any> = {}) {
        const prePopulate: PiniaPlugin = ({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
            }
        }
        const pinia = createPinia()
        pinia.use(prePopulate)
        setActivePinia(pinia)

        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { Add_Servings_to_Shopping: 'Add {servings} servings' } }, missingWarn: false, fallbackWarn: false })
        const router = createRouter({
            history: createMemoryHistory(),
            routes: [{ path: '/', component: { template: '<div/>' } }],
        })

        return mount(AddToShoppingDialog, {
            props: { recipe, modelValue: true, ...extraProps },
            global: {
                plugins: [pinia, i18n, router],
                stubs: {
                    ModelSelect: { template: '<div class="stub-model-select"/>' },
                    VClosableCardTitle: { template: '<div class="stub-title"/>' },
                    PantryJarIndicator: { props: ['inInventory', 'earliestExpiry'], template: '<span/>' },
                },
            },
        })
    }

    it('mounts without error and loads the recipe', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 1, steps: [makeStep({ ingredients: [makeIngredient()] })], servings: 4 }))
        apiMock.apiRecipeRelatedList.mockResolvedValue([])

        const wrapper = mountDialog()
        await flushPromises()

        expect(wrapper.exists()).toBe(true)
        expect(apiMock.apiRecipeRetrieve).toHaveBeenCalledWith({ id: 1 })
        // the recipe's one ingredient is offered
        expect(document.body.querySelectorAll('[data-test="shopping-row"]')).toHaveLength(1)
    })

    it('saves an unsaved plan before adding, and links the shopping list to it', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 1, steps: [makeStep({ ingredients: [makeIngredient()] })], servings: 4 }))
        apiMock.apiRecipeRelatedList.mockResolvedValue([])
        apiMock.apiShoppingListRecipeCreate = vi.fn().mockResolvedValue({id: 5})
        apiMock.apiShoppingListRecipeBulkCreateEntriesCreate = vi.fn().mockResolvedValue({})
        const onBeforeCommit = vi.fn().mockResolvedValue({id: 77})
        mountDialog(undefined, { mealPlan: {servings: 2}, onBeforeCommit })
        await flushPromises()

        document.body.querySelector<HTMLElement>('[data-test="add-to-shopping"]')!.click()
        await flushPromises()

        expect(onBeforeCommit).toHaveBeenCalledTimes(1)
        expect(apiMock.apiShoppingListRecipeCreate).toHaveBeenCalledWith({shoppingListRecipe: {recipe: 1, servings: 2, mealplan: 77}})
    })

    it('links the shopping list to a plan that is already saved, without saving it again', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 1, steps: [makeStep({ ingredients: [makeIngredient()] })], servings: 4 }))
        apiMock.apiRecipeRelatedList.mockResolvedValue([])
        apiMock.apiShoppingListRecipeCreate = vi.fn().mockResolvedValue({id: 5})
        apiMock.apiShoppingListRecipeBulkCreateEntriesCreate = vi.fn().mockResolvedValue({})
        const onBeforeCommit = vi.fn()

        mountDialog(undefined, { mealPlan: { id: 5, servings: 3 }, onBeforeCommit })
        await flushPromises()
        document.body.querySelector<HTMLElement>('[data-test="add-to-shopping"]')!.click()
        await flushPromises()

        expect(onBeforeCommit).not.toHaveBeenCalled()
        expect(apiMock.apiShoppingListRecipeCreate).toHaveBeenCalledWith({shoppingListRecipe: {recipe: 1, servings: 3, mealplan: 5}})
    })

    it('reports a recipe that cannot be loaded', async () => {
        const failure = new Error('gone')
        apiMock.apiRecipeRetrieve.mockRejectedValue(failure)
        // held back: with it answered, the preview throws on the recipe it does not have (x-P1-071)
        apiMock.apiRecipeRelatedList.mockReturnValue(new Promise(() => {}))

        mountDialog()
        await flushPromises()

        expect(addErrorMock).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, failure)
    })

    it('closes the dialog and re-emits created when the shared preview emits created', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 1, steps: [makeStep({ ingredients: [makeIngredient()] })], servings: 4 }))
        apiMock.apiRecipeRelatedList.mockResolvedValue([])

        const wrapper = mountDialog()
        await flushPromises()

        wrapper.findComponent(RecipeShoppingPreview).vm.$emit('created')
        await flushPromises()

        expect(wrapper.emitted('created')).toBeTruthy()
        expect((wrapper.vm as any).dialog).toBe(false)
    })

    // the dialog's own button, in its footer, adds what the preview shows
    it('adds from a button in the footer, not one in the body', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 1, steps: [makeStep({ ingredients: [makeIngredient()] })], servings: 4 }))
        apiMock.apiRecipeRelatedList.mockResolvedValue([])
        const wrapper = mountDialog()
        await flushPromises()
        const buttons = () => Array.from(document.body.querySelectorAll<HTMLElement>('[data-test="add-to-shopping"]'))
        expect(buttons()).toHaveLength(1)
        expect(buttons()[0].closest('.chrome-bar--bottom')).not.toBeNull()

        apiMock.apiShoppingListRecipeCreate = vi.fn().mockResolvedValue({id: 5})
        apiMock.apiShoppingListRecipeBulkCreateEntriesCreate = vi.fn().mockResolvedValue({})
        buttons()[0].click()
        await flushPromises()

        expect(apiMock.apiShoppingListRecipeCreate).toHaveBeenCalled()
    })

    it('title reflects the servings bound from the shared preview', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 1, steps: [makeStep({ ingredients: [makeIngredient()] })], servings: 3 }))
        apiMock.apiRecipeRelatedList.mockResolvedValue([])

        const wrapper = mountDialog()
        await flushPromises()
        // the recipe's own servings (3) is applied as the initial value once loaded
        expect(document.body.innerHTML).not.toContain('undefined')
        expect(wrapper.findComponent(DialogShell).props('title')).toBe('Add 3 servings')
    })

    // the dialog shell asks before it discards, once it is told something was changed
    describe('unsaved choices', () => {
        async function opened() {
            apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 1, steps: [makeStep({ ingredients: [makeIngredient({ isHeader: false })] })], servings: 4 }))
            apiMock.apiRecipeRelatedList.mockResolvedValue([])
            const wrapper = mountDialog()
            await flushPromises()
            return wrapper
        }

        it('has none as long as nothing was touched', async () => {
            const wrapper = await opened()
            expect(wrapper.findComponent(DialogShell).props('dirty')).toBe(false)
        })

        it('has some once an ingredient is ticked or unticked', async () => {
            const wrapper = await opened()
            const row = document.body.querySelector('[data-test="shopping-row"]') as HTMLElement
            row.click()
            await flushPromises()
            expect(wrapper.findComponent(DialogShell).props('dirty')).toBe(true)
        })

        it('has some once the servings are changed', async () => {
            const wrapper = await opened()
            wrapper.findComponent(ScalableNumberInput).vm.$emit('update:modelValue', 9)
            await flushPromises()
            expect(wrapper.findComponent(DialogShell).props('dirty')).toBe(true)
        })
    })
})

describe('AddToShoppingDialog when the recipe cannot be read', () => {
    beforeEach(() => {
        document.body.innerHTML = ''
        resetApiMock()
        apiMock.apiRecipeRetrieve = vi.fn().mockRejectedValue(new Error('offline'))
        apiMock.apiRecipeRelatedList = vi.fn().mockRejectedValue(new Error('offline'))
    })

    it('cannot add', async () => {
        const pinia = createPinia()
        pinia.use(({store}) => { if (store.$id === 'user_preference_store') store.userSettings = makeUserPreference() as any })
        setActivePinia(pinia)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
        const wrapper = mount(AddToShoppingDialog, {props: {recipe: makeRecipe({id: 1}), modelValue: true}, global: {plugins: [pinia, i18n, router], stubs: {ModelSelect: true}}})
        await flushPromises()

        expect((document.body.querySelector('[data-test="add-to-shopping"]') as HTMLButtonElement).disabled).toBe(true)
        wrapper.unmount()
    })
})
