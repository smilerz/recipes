import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, type PiniaPlugin } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeRecipe, makeFood, makeUserPreference, makeSpace } from '@/__tests__/factories'
import type { Component } from 'vue'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
        useClipboard: () => ({ copy: vi.fn(), copied: ref(false) }),
        useWakeLock: () => ({ request: vi.fn(), release: vi.fn() }),
        useUrlSearchParams: () => ({}),
        useResizeObserver: () => ({ stop: vi.fn() }),
        useDebounceFn: (fn: any) => fn,
    }
})

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({ value: false }),
}))

vi.mock('@/utils/cookie', () => ({
    getCookie: () => 'test-csrf-token',
}))

vi.mock('@/types/Models', async () => {
    const actual = await vi.importActual<any>('@/types/Models')
    return {
        ...actual,
        getGenericModelFromString: () => ({
            model: {
                name: 'Food',
                localizationKey: 'Food',
                isMerge: true,
                disableCreate: false,
                editorComponent: { template: '<div/>' },
            },
            list: vi.fn().mockResolvedValue({ results: [], count: 0 }),
            retrieve: vi.fn().mockResolvedValue(makeFood()),
            getLabel: (obj: any) => obj?.name ?? '',
            getTableHeaders: () => [],
        }),
    }
})

import ExternalRecipeViewer from '@/components/display/ExternalRecipeViewer.vue'
import ModelEditDialog from '@/components/dialogs/ModelEditDialog.vue'

// the dialog loads the editor of its model when shown; this one stands in for it
vi.mock('@/components/model_editors/KeywordEditor.vue', () => ({
    __isTeleport: false, __isKeepAlive: false, __isSuspense: false, __esModule: true, [Symbol.toStringTag]: 'Module',
    default: { name: 'KeywordEditor', props: ['item', 'itemId'], emits: ['save', 'create', 'delete', 'changedState'], template: '<div/>' },
}))

function createTestApp() {
    const prePopulate: PiniaPlugin = ({ store }) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference() as any
            store.activeSpace = makeSpace() as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)

    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/', name: 'StartPage', component: { template: '<div/>' } },
            { path: '/recipe/:id', name: 'RecipeViewPage', component: { template: '<div/>' } },
            { path: '/edit/:model/:id?', name: 'ModelEditPage', component: { template: '<div/>' } },
            { path: '/delete/:model/:id', name: 'ModelDeletePage', component: { template: '<div/>' } },
        ],
    })

    return { pinia, i18n, router }
}

function smokeMount(component: Component, props: Record<string, any> = {}, extraStubs: Record<string, any> = {}) {
    const { pinia, i18n, router } = createTestApp()
    return mount(component, {
        props,
        global: {
            plugins: [pinia, i18n, router],
            stubs: {
                ModelSelect: { template: '<div class="stub-model-select"/>' },
                VClosableCardTitle: { template: '<div class="stub-closable-title"/>' },
                RecipeContextMenu: { template: '<div class="stub-context-menu"/>' },
                RecipeImage: { template: '<div class="stub-recipe-image"/>' },
                IngredientsTable: { template: '<div class="stub-ingredients-table"/>' },
                IngredientsTableRow: { template: '<div class="stub-ingredients-row"/>' },
                Instructions: { template: '<div class="stub-instructions"/>' },
                StepsOverview: { template: '<div class="stub-steps-overview"/>' },
                AddToShoppingDialog: { template: '<div class="stub-add-shopping"/>' },
                RecipeShareDialog: { template: '<div class="stub-share-dialog"/>' },
                ...extraStubs,
            },
        },
    })
}

describe('Component smoke tests', () => {
    beforeEach(() => {
        resetApiMock()
        if (!document.querySelector('base')) {
            const base = document.createElement('base')
            base.href = 'http://localhost:8000/'
            document.head.appendChild(base)
        }
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe())
        apiMock.apiRecipeList.mockResolvedValue({ results: [], count: 0 })
        apiMock.apiFoodUpdate.mockResolvedValue({})
    })

    it('ExternalRecipeViewer mounts', async () => {
        const w = smokeMount(ExternalRecipeViewer, { recipe: makeRecipe({ sourceUrl: 'https://example.com', internal: false, filePath: 'scan.pdf' }) })
        await flushPromises()
        expect(w.text()).toContain('ExternalRecipe')
        expect(w.find('iframe').attributes('src')).toBe('/view-recipe-pdf/1/')
    })

    it('ExternalRecipeViewer shows no document for a recipe without a file', async () => {
        const w = smokeMount(ExternalRecipeViewer, { recipe: makeRecipe({ internal: false, filePath: '' }) })
        await flushPromises()
        expect(w.find('iframe').exists()).toBe(false)
        expect(w.findComponent({ name: 'VImg' }).exists()).toBe(false)
    })

    it('ModelEditDialog mounts', () => {
        const w = smokeMount(ModelEditDialog, { model: 'Food' })
        expect(w.findComponent({ name: 'VDialog' }).props()).toMatchObject({ modelValue: undefined, activator: 'parent', persistent: false })
        w.unmount()
    })
})

describe('ModelEditDialog, opened', () => {
    async function open(extra: Record<string, any> = {}) {
        const w = smokeMount(ModelEditDialog, { model: 'Keyword', modelValue: true, itemId: 12, ...extra }, {
            VDialog: { name: 'VDialog', props: ['modelValue', 'persistent'], template: '<div><slot /></div>' },
        })
        await vi.dynamicImportSettled()
        await flushPromises()
        const editor = w.findComponent({ name: 'KeywordEditor' })
        const dialog = () => w.findComponent({ name: 'VDialog' })
        return { w, editor, dialog }
    }

    it('shows the editor of its model, and holds the dialog open while the editor has changes', async () => {
        const { editor, dialog } = await open()
        expect(editor.props('itemId')).toBe(12)
        expect(dialog().props('persistent')).toBe(false)

        editor.vm.$emit('changedState', true)
        await flushPromises()

        expect(dialog().props('persistent')).toBe(true)
    })

    it.each(['save', 'create', 'delete'])('passes %s on and closes', async (event) => {
        const { w, editor } = await open()

        editor.vm.$emit(event, { id: 8 })
        await flushPromises()

        expect(w.emitted(event)).toEqual([[{ id: 8 }]])
        expect(w.emitted('update:modelValue')?.at(-1)).toEqual([false])
    })

    it('stays open after a create when told to', async () => {
        const { w, editor } = await open({ closeAfterCreate: false })

        editor.vm.$emit('create', { id: 8 })
        await flushPromises()

        expect(w.emitted('create')).toEqual([[{ id: 8 }]])
        expect(w.emitted('update:modelValue')).toBeUndefined()
    })
})

describe('ExternalRecipeViewer with a picture', () => {
    it('shows the picture of the recipe file, and no document frame', async () => {
        const w = smokeMount(ExternalRecipeViewer, { recipe: makeRecipe({ id: 6, internal: false, filePath: 'scan.jpg' }) })
        await flushPromises()

        expect(w.findComponent({ name: 'VImg' }).props('src')).toBe('/api/get_recipe_file/6/')
        expect(w.find('iframe').exists()).toBe(false)
    })
})
