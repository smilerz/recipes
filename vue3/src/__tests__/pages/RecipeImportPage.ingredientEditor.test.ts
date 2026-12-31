/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first):
 * the "Ingredient Editor" dialog of the import's step editor: the ingredient's text, amount, unit, food and note.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createMemoryHistory, createRouter} from 'vue-router'

const {createRecipeImageFromUrlMock, apiRecipeCreateMock, doAiImportMock, addErrorMock, accessTokenListMock, accessTokenRotateMock} = vi.hoisted(() => ({
    accessTokenListMock: vi.fn(() => Promise.resolve([] as any[])),
    accessTokenRotateMock: vi.fn(),
    createRecipeImageFromUrlMock: vi.fn(),
    apiRecipeCreateMock: vi.fn(),
    doAiImportMock: vi.fn(),
    addErrorMock: vi.fn(),
}))

vi.mock('@/composables/useFileApi', () => ({
    useFileApi: () => ({
        createRecipeImageFromUrl: createRecipeImageFromUrlMock,
        doAiImport: doAiImportMock,
        doAppImport: vi.fn(),
        fileApiLoading: {value: false},
    }),
}))
// useMessageStore lazily creates its store on first use, and the real store's setup
// calls useI18n() - fine when first triggered from inside a component's own setup/render,
// but these tests invoke page methods directly (bypassing Vue's instance context), so the
// real store must be mocked out rather than lazily constructed mid-test.
vi.mock('@/stores/MessageStore', async (imp) => ({
    ...(await imp<any>()),
    useMessageStore: () => ({addError: addErrorMock, addMessage: vi.fn(), addPreparedMessage: vi.fn()}),
}))
vi.mock('@/openapi', async (imp) => ({
    ...(await imp<any>()),
    ApiApi: class {
        apiRecipeCreate = apiRecipeCreateMock
        apiAccessTokenList = accessTokenListMock
        apiAccessTokenCreate = vi.fn().mockResolvedValue({token: 'bm'})
        apiAccessTokenRotateCreate = accessTokenRotateMock
    },
}))

import RecipeImportPage from '@/pages/RecipeImportPage.vue'


// shows its content only while open, like the real dialog (which teleports it)
const DialogStub = defineComponent({
    inheritAttrs: false,
    props: ['modelValue'],
    emits: ['update:modelValue'],
    setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) },
})

function mountFull() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            {path: '/', name: 'StartPage', component: {template: '<div/>'}},
            {path: '/recipe/view/:id', name: 'RecipeViewPage', component: {template: '<div/>'}},
            {path: '/edit/:model/:id', name: 'ModelEditPage', component: {template: '<div/>'}},
        ],
    })
    return mount(RecipeImportPage, {global: {plugins: [createPinia(), i18n, router], stubs: {VDialog: DialogStub, ModelSelect: true, SourceImagePicker: true}}})
}

async function openEditor(ingredient: Record<string, any>) {
    const wrapper = mountFull()
    const vm = wrapper.vm as any
    vm.stepper = 'step_editor'
    vm.importResponse = {recipe: {keywords: [], steps: [{instruction: 'chop', ingredients: [ingredient]}]}}
    await flushPromises()
    // what the Edit entry of the ingredient's menu does
    vm.editingIngredient = vm.importResponse.recipe.steps[0].ingredients[0]
    vm.dialog = true
    await flushPromises()
    const dialog = wrapper.findAll('.dialog-stub').find(d => d.text().includes('Ingredient Editor'))!
    return {wrapper, vm, dialog}
}

const inputOf = (dialog: any, label: string) => dialog.findAll('.v-text-field').find((f: any) => f.text().includes(label))!.find('input')

describe('RecipeImportPage Ingredient Editor dialog', () => {
    beforeEach(() => { setActivePinia(createPinia()) })

    it('shows the ingredient: its original text (not editable), amount, unit, food and note', async () => {
        const {dialog} = await openEditor({originalText: '2 cups flour, sifted', amount: 2, unit: {name: 'cup'}, food: {name: 'flour'}, note: 'sifted'})

        expect(dialog.find('.v-card-title').text()).toContain('Ingredient Editor')
        expect((inputOf(dialog, 'Original_Text').element as HTMLInputElement).value).toBe('2 cups flour, sifted')
        expect(inputOf(dialog, 'Original_Text').attributes('readonly')).toBeDefined()
        expect((inputOf(dialog, 'Amount').element as HTMLInputElement).value).toBe('2')
        expect((inputOf(dialog, 'Unit').element as HTMLInputElement).value).toBe('cup')
        expect((inputOf(dialog, 'Food').element as HTMLInputElement).value).toBe('flour')
        expect((inputOf(dialog, 'Note').element as HTMLInputElement).value).toBe('sifted')
    })

    it('writes what is typed back into the ingredient of the step', async () => {
        const {vm, dialog} = await openEditor({originalText: '1 onion', amount: 1, unit: {name: 'cup'}, food: {name: 'onion'}, note: ''})

        await inputOf(dialog, 'Amount').setValue('3')
        await inputOf(dialog, 'Unit').setValue('bunch')
        await inputOf(dialog, 'Food').setValue('scallion')
        await inputOf(dialog, 'Note').setValue('thin')

        const saved = vm.importResponse.recipe.steps[0].ingredients[0]
        expect(saved).toMatchObject({amount: '3', unit: {name: 'bunch'}, food: {name: 'scallion'}, note: 'thin'})
    })

    it('removes the unit with its delete button and offers a Unit button that adds an empty one back', async () => {
        const {vm, dialog} = await openEditor({originalText: '1 onion', amount: 1, unit: {name: 'cup'}, food: {name: 'onion'}, note: ''})

        await dialog.find('.v-text-field .v-field__append-inner .v-btn').trigger('click')
        expect(vm.importResponse.recipe.steps[0].ingredients[0].unit).toBeUndefined()
        expect(dialog.findAll('.v-text-field').some((f: any) => f.text().includes('Unit'))).toBe(false)

        await dialog.findAll('button').find((b: any) => b.text() == 'Unit')!.trigger('click')

        expect(vm.importResponse.recipe.steps[0].ingredients[0].unit).toEqual({name: ''})
        expect(dialog.findAll('.v-text-field').some((f: any) => f.text().includes('Unit'))).toBe(true)
    })

    it('shows the ingredient whose own Edit entry was chosen', async () => {
        const wrapper = mountFull()
        const vm = wrapper.vm as any
        vm.stepper = 'step_editor'
        vm.importResponse = {recipe: {keywords: [], steps: [{instruction: 'chop', ingredients: [
            {originalText: '1 onion', amount: 1, food: {name: 'onion'}, note: ''},
            {originalText: '2 leeks', amount: 2, food: {name: 'leek'}, note: 'washed'},
        ]}]}}
        await flushPromises()
        const row = wrapper.findAll('.v-list-item').find(item => item.text().includes('leek'))!
        await row.get('.v-list-item__append button').trigger('click')
        await flushPromises()

        const edit = [...document.querySelectorAll<HTMLElement>('.v-overlay .v-list-item')].find(item => item.textContent!.includes('Edit'))!
        edit.click()
        await flushPromises()

        const dialog = wrapper.findAll('.dialog-stub').find(d => d.text().includes('Ingredient Editor'))!
        expect((inputOf(dialog, 'Original_Text').element as HTMLInputElement).value).toBe('2 leeks')
        expect((inputOf(dialog, 'Food').element as HTMLInputElement).value).toBe('leek')
        wrapper.unmount()
    })

    it('keeps what was typed when closed from Save', async () => {
        const {vm, dialog} = await openEditor({originalText: '1 onion', amount: 1, food: {name: 'onion'}, note: ''})

        await inputOf(dialog, 'Note').setValue('diced')
        await dialog.findAll('button').find((b: any) => b.text() == 'Save')!.trigger('click')
        await flushPromises()

        expect(vm.dialog).toBe(false)
        expect(vm.importResponse.recipe.steps[0].ingredients[0].note).toBe('diced')
    })

    it('closes from Save', async () => {
        const {wrapper, dialog} = await openEditor({originalText: '1 onion', amount: 1, food: {name: 'onion'}, note: ''})

        await dialog.findAll('button').find((b: any) => b.text() == 'Save')!.trigger('click')
        await flushPromises()

        expect(wrapper.findAll('.dialog-stub').some(d => d.text().includes('Ingredient Editor'))).toBe(false)
    })
})
