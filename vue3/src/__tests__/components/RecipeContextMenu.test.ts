import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, type PiniaPlugin } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { makeRecipeOverview, makeUserPreference, makeSpace } from '../factories'
import { apiMock, resetApiMock } from '../api-mock'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/openapi')>()),
    ApiApi: class { constructor() { return apiMock } },
}))

const {addError} = vi.hoisted(() => ({addError: vi.fn()}))

// the real store needs i18n in its setup; deleting reports its outcome through it
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/stores/MessageStore')>()),
    useMessageStore: () => ({ addError, addPreparedMessage: vi.fn() }),
}))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
        useClipboard: () => ({ copy: vi.fn(), copied: ref(false) }),
        useWakeLock: () => ({ request: vi.fn(), release: vi.fn() }),
        useUrlSearchParams: () => ({}),
    }
})

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({ value: false }),
}))

vi.mock('@/utils/cookie', () => ({
    getCookie: () => 'test-csrf-token',
}))

import RecipeContextMenu from '@/components/inputs/RecipeContextMenu.vue'
import { useRecipeViewSettings } from '@/composables/useRecipeViewSettings'

const useUpOpenSpy = vi.fn()
// the app's confirmation dialog, which answers with what the test sets
const confirmOpen = vi.fn()
const ConfirmStub = defineComponent({ setup(_, { expose }) { expose({ open: confirmOpen }); return () => h('div', { class: 'stub-confirm' }) } })

function mountMenu(deviceOverrides: Record<string, any> = {}, props: Record<string, any> = {}) {
    const prePopulate: PiniaPlugin = ({ store }) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference() as any
            store.activeSpace = makeSpace() as any
            if (Object.keys(deviceOverrides).length > 0) {
                Object.assign(store.deviceSettings, deviceOverrides)
            }
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({
        legacy: false, locale: 'en',
        messages: { en: {
            Edit: 'Edit', Add_to_Plan: 'Add to Plan', Add_to_Shopping: 'Add to Shopping',
            Edit_Books: 'Edit Books', Log_Cooking: 'Log Cooking', Edit_Photo: 'Edit Photo', Preview: 'Preview',
            Property_Editor: 'Property Editor', Share: 'Share', Export: 'Export',
            Duplicate: 'Duplicate', Print: 'Print', Delete: 'Delete', Copy: 'Copy',
            DisplaySettings: 'Display Settings', UseUp: 'Use up', PantryForThisRecipe: 'Pantry for this recipe',
        }},
        missingWarn: false, fallbackWarn: false,
    })
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/', name: 'StartPage', component: { template: '<div/>' } },
            { path: '/recipe/:id', name: 'RecipeViewPage', component: { template: '<div/>' } },
            { path: '/edit/:model/:id?', name: 'ModelEditPage', component: { template: '<div/>' } },
            { path: '/delete/:model/:id', name: 'ModelDeletePage', component: { template: '<div/>' } },
            { path: '/property-editor', name: 'PropertyEditorPage', component: { template: '<div/>' } },
        ],
    })

    return mount(RecipeContextMenu, {
        props: { recipe: makeRecipeOverview(), ...props },
        global: {
            plugins: [pinia, i18n, router],
            stubs: {
                'v-menu': { template: '<div class="stub-v-menu"><slot /></div>' },
                ModelEditDialog: { template: '<div class="stub-model-edit-dialog"/>' },
                RecipeShareDialog: defineComponent({
                    name: 'RecipeShareDialog',
                    // Faithful to the real component: it is v-model controlled (modelValue), NOT
                    // its own internal activator="parent" toggle, which the outer Actions v-menu's
                    // close-on-content-click could not coordinate with (#14: menu never closed).
                    props: { recipe: Object, modelValue: Boolean },
                    emits: ['update:modelValue'],
                    template: '<div class="stub-share-dialog" :data-open="modelValue"/>',
                }),
                AddToShoppingDialog: defineComponent({
                    name: 'AddToShoppingDialog',
                    // Faithful to the real component: it is v-model controlled (modelValue), NOT an
                    // `open` prop. A stub with a phantom `open` prop is what masked D10.
                    props: { recipe: Object, mealPlan: Object, modelValue: Boolean },
                    emits: ['update:modelValue'],
                    template: '<div class="stub-add-shopping" :data-open="modelValue"/>',
                }),
                EditRecipeBooksDialog: { template: '<div class="stub-add-book-dialog"/>' },
                LogCookingDialog: { template: '<div class="stub-log-cooking-dialog"/>' },
                ActionConfirmDialog: ConfirmStub,
                DialogShell: { name: 'DialogShell', props: ['modelValue', 'title'], emits: ['update:modelValue'], template: '<div class="stub-photo-dialog" v-if="modelValue"><slot/></div>' },
                RecipeImageEditor: { name: 'RecipeImageEditor', props: ['recipeId', 'images'], template: '<div class="stub-image-editor"/>' },
                UseUpDialog: defineComponent({
                    name: 'UseUpDialog',
                    setup(_, { expose }) {
                        expose({ open: useUpOpenSpy })
                        return () => null
                    },
                }),
            },
        },
    })
}

describe('RecipeContextMenu', () => {
    beforeEach(() => {
        resetApiMock()
    })

    describe('preview', () => {
        const previewItem = (w: ReturnType<typeof mountMenu>) => w.findAll('.v-list-item').find(i => i.text().includes('Preview'))

        // the only way to the preview without a long press, so it is not part of the trimmed down card menu
        it('is in a card menu, also one trimmed down to a single item', () => {
            expect(previewItem(mountMenu())).toBeTruthy()
            expect(previewItem(mountMenu({ card_visibleMenuItems: ['edit'] }))).toBeTruthy()
        })

        it('is not in the menu of the recipe page, which already shows the whole recipe', () => {
            expect(previewItem(mountMenu({}, { context: 'view' }))).toBeFalsy()
        })

        it('tells the card to open the preview when it is chosen', async () => {
            const w = mountMenu({ card_visibleMenuItems: ['edit'] })
            await previewItem(w)!.trigger('click')
            expect(w.emitted('preview')).toHaveLength(1)
        })
    })

    describe('visibility config', () => {
        it('shows default menu items', () => {
            const w = mountMenu()
            const text = w.text()
            expect(text).toContain('Edit')
            expect(text).toContain('Add to Plan')
            expect(text).toContain('Add to Shopping')
            expect(text).toContain('Property Editor')
            expect(text).toContain('Share')
            expect(text).toContain('Duplicate')
            expect(text).toContain('Print')
        })

        it('hides new items by default', () => {
            const w = mountMenu()
            const text = w.text()
            expect(text).not.toContain('Edit Books')
            expect(text).not.toContain('Log Cooking')
            expect(text).not.toContain('Edit Photo')
            expect(text).not.toContain('Export')
            expect(text).not.toContain('Delete')
        })

        it('hides items removed from card_visibleMenuItems', () => {
            const w = mountMenu({
                card_visibleMenuItems: ['edit', 'print'],
            })
            const text = w.text()
            expect(text).toContain('Edit')
            expect(text).toContain('Print')
            expect(text).not.toContain('Add to Plan')
            expect(text).not.toContain('Share')
            expect(text).not.toContain('Duplicate')
        })

        it('shows new items when added to card_visibleMenuItems', () => {
            const w = mountMenu({
                card_visibleMenuItems: ['edit', 'book', 'cooklog', 'photo', 'export', 'delete'],
            })
            const text = w.text()
            expect(text).toContain('Edit Books')
            expect(text).toContain('Log Cooking')
            expect(text).toContain('Edit Photo')
            expect(text).toContain('Export')
            expect(text).toContain('Delete')
        })
    })

    describe('exact entries', () => {
        const labels = (w: ReturnType<typeof mountMenu>) => w.findAll('.v-list-item').map(i => i.text())

        it('are only the ones the card setting names, plus Preview and Display Settings', () => {
            expect(labels(mountMenu({ card_visibleMenuItems: ['edit', 'print'] }))).toEqual(['Edit', 'Preview', 'Print', 'Display Settings'])
        })

        it('keep Edit apart from Edit Books and Edit Photo', () => {
            expect(labels(mountMenu({ card_visibleMenuItems: ['book', 'photo'] }))).toEqual(['Preview', 'Edit Books', 'Edit Photo', 'Display Settings'])
        })
    })

    describe('display settings entry', () => {
        it('renders Display Settings on a card route (e.g. SearchPage)', async () => {
            // Default props.context = 'card'; default route is the StartPage stub from
            // mountMenu() above, which is a card-context route, not RecipeViewPage.
            const w = mountMenu()
            expect(w.text()).toContain('Display Settings')

            const {isOpen} = useRecipeViewSettings()
            isOpen.value = false
            await w.findAll('.v-list-item').find(i => i.text() === 'Display Settings')!.trigger('click')
            expect(isOpen.value).toBe(true)
        })

        it('renders Display Settings when on RecipeViewPage', async () => {
            const w = mountMenu({}, { context: 'view' })
            const r = w.vm.$.appContext.config.globalProperties.$router
            await r.push({ name: 'RecipeViewPage', params: { id: '1' } })
            await w.vm.$nextTick()
            expect(w.text()).toContain('Display Settings')

            const {isOpen} = useRecipeViewSettings()
            isOpen.value = false
            await w.findAll('.v-list-item').find(i => i.text() === 'Display Settings')!.trigger('click')
            expect(isOpen.value).toBe(true)
        })
    })

    describe('context gating', () => {
        // photo is intentionally NOT card-only (#10): a quick-edit path already existed for
        // cards, and gating it off the recipe view meant changing a photo required the full
        // edit -> navigate -> save round trip. cooklog stays card-only (unchanged).
        it('hides cooklog (still card-only) but shows photo (#10) when context is view', () => {
            const w = mountMenu({
                card_visibleMenuItems: ['edit', 'book', 'cooklog', 'photo'],
            }, { context: 'view' })
            const text = w.text()
            expect(text).toContain('Edit')
            expect(text).toContain('Edit Books')
            expect(text).not.toContain('Log Cooking')
            expect(text).toContain('Edit Photo')
        })

        it('shows card-only items when context is card', () => {
            const w = mountMenu({
                card_visibleMenuItems: ['edit', 'cooklog', 'photo'],
            }, { context: 'card' })
            const text = w.text()
            expect(text).toContain('Log Cooking')
            expect(text).toContain('Edit Photo')
        })
    })

    // D13: card_visibleMenuItems is a CARD decluttering preference and must not gate the
    // recipe-view menu. The view is the canonical full menu, so an item trimmed from cards
    // still shows on the recipe view (and stays hidden on the card).
    describe('view menu ignores the card visibility list (D13)', () => {
        it('shows items on the recipe view even when the card list excludes them', () => {
            const w = mountMenu({ card_visibleMenuItems: ['edit'] }, { context: 'view' })
            const text = w.text()
            expect(text).toContain('Share')
            expect(text).toContain('Add to Plan')
            expect(text).toContain('Duplicate')
        })

        it('still hides those items on a card when the card list excludes them', () => {
            const w = mountMenu({ card_visibleMenuItems: ['edit'] }, { context: 'card' })
            const text = w.text()
            expect(text).toContain('Edit')
            expect(text).not.toContain('Share')
            expect(text).not.toContain('Add to Plan')
        })
    })
})

// the recipe view's action bar (shown when the name row has scrolled away): the actions used while cooking as labelled buttons, then the menu
describe('quick actions (bar context)', () => {
    beforeEach(() => { resetApiMock() })

    it('shows Edit, Shopping, Log cooking and Meal plan as labelled buttons, and the menu after them', () => {
        const w = mountMenu({}, { context: 'bar' })

        for (const key of ['edit', 'shopping', 'cooklog', 'plan']) {
            expect(w.find(`[data-test="quick-${key}"]`).exists(), key).toBe(true)
        }
        expect(w.get('[data-test="quick-edit"]').text()).toBe('Edit')
        expect(w.find('[aria-label="Actions"]').exists()).toBe(true)
    })

    it('shows the whole set whatever the card setting trims, like the recipe view', () => {
        const w = mountMenu({ card_visibleMenuItems: [] }, { context: 'bar' })

        expect(w.find('[data-test="quick-plan"]').exists()).toBe(true)
        expect(w.find('[data-test="quick-shopping"]').exists()).toBe(true)
    })

    it('opens the dialog of the action that is tapped', async () => {
        const w = mountMenu({}, { context: 'bar' })
        expect(w.get('.stub-add-shopping').attributes('data-open')).toBe('false')
        expect(w.find('.stub-log-cooking-dialog').exists()).toBe(false)

        await w.get('[data-test="quick-shopping"]').trigger('click')
        await w.get('[data-test="quick-cooklog"]').trigger('click')

        expect(w.get('.stub-add-shopping').attributes('data-open')).toBe('true')
        expect(w.find('.stub-log-cooking-dialog').exists()).toBe(true)
    })

    it('has no quick buttons on a card or on the recipe view, which have the menu and Use up', () => {
        expect(mountMenu({}, { context: 'card' }).find('[data-test="quick-edit"]').exists()).toBe(false)
        expect(mountMenu({}, { context: 'view' }).find('[data-test="quick-edit"]').exists()).toBe(false)
        expect(mountMenu({}, { context: 'bar' }).text()).not.toContain('Use up')
    })
})

describe('use up (view context only)', () => {
    beforeEach(() => { resetApiMock(); useUpOpenSpy.mockClear() })

    const recipeWithFoods = {
        id: 5, name: 'Pancakes',
        steps: [{ingredients: [{food: {id: 1, name: 'Flour'}}, {food: {id: 2, name: 'Milk'}}]}],
    }

    it('shows Use up on the recipe view', () => {
        const w = mountMenu({}, { context: 'view', recipe: recipeWithFoods })
        expect(w.text()).toContain('Use up')
    })

    it('does not show Use up on a card (avoids card_visibleMenuItems gating entirely)', () => {
        const w = mountMenu({}, { context: 'card', recipe: recipeWithFoods })
        expect(w.text()).not.toContain('Use up')
    })

    it('opens the dialog scoped to the recipe food ids from the visible button', async () => {
        const w = mountMenu({}, { context: 'view', recipe: recipeWithFoods })
        const btn = w.findAll('button').find(el => el.text().includes('Use up'))
        await btn!.trigger('click')
        await w.vm.$nextTick()

        expect(useUpOpenSpy).toHaveBeenCalledTimes(1)
        expect(useUpOpenSpy.mock.calls[0][0].foodIds.sort()).toEqual([1, 2])
    })
})

// #10 follow-up: the persistent icon overlay on RecipeView's hero image triggers this from
// outside the component (via a ref), since the dialog/state live here, not on the image itself.
describe('photo editor exposed for external trigger', () => {
    beforeEach(() => resetApiMock())

    it('openPhotoEditor is callable from outside the component', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue({id: 5, images: [{id: 61}]})
        const w = mountMenu({}, { context: 'view', recipe: { id: 5, name: 'Pancakes', steps: [], images: [{id: 99}] } })
        expect(w.find('.stub-image-editor').exists()).toBe(false)
        await (w.vm as any).openPhotoEditor()
        await w.vm.$nextTick()
        expect(apiMock.apiRecipeRetrieve).toHaveBeenCalledWith({ id: 5 })
        // the editor opens on the images just fetched, not on those the menu was given
        const editor = w.findComponent({ name: 'RecipeImageEditor' })
        expect(editor.props('recipeId')).toBe(5)
        expect(editor.props('images')).toEqual([{id: 61}])
    })
})

describe('closing the photo editor', () => {
    beforeEach(() => resetApiMock())

    // a list card is given an overview; the full recipe that is read again has neither of the two fields its badges come from
    async function changePhoto(image: string | undefined) {
        const overview = makeRecipeOverview({id: 5, image: 'old.jpg', makenow: true, _new: true})
        apiMock.apiRecipeRetrieve.mockResolvedValue({id: 5, name: overview.name, image, images: [], steps: []})
        const w = mountMenu({card_visibleMenuItems: ['photo']}, {context: 'card', recipe: overview})
        await (w.vm as any).openPhotoEditor()
        await flushPromises()
        const dialog = w.findAllComponents({name: 'DialogShell'}).find(d => d.find('.stub-image-editor').exists())!
        dialog.vm.$emit('update:modelValue', false)
        await flushPromises()
        return w.emitted('update:recipe')![0]![0] as any
    }

    it('reports the new picture and keeps what only the list knows about the recipe', async () => {
        expect(await changePhoto('new.jpg')).toMatchObject({id: 5, image: 'new.jpg', makenow: true, _new: true})
    })

    it('reports a removed picture as removed', async () => {
        expect((await changePhoto(undefined)).image).toBeUndefined()
    })
})

describe('shopping dialog isolation (E-shopping / D10)', () => {
    it('clicking Add to Shopping opens AddToShoppingDialog via v-model (D10: menu item was a no-op)', async () => {
        const w = mountMenu({}, { context: 'card' })

        // Dialog stub must be mounted (always in DOM, controlled by v-model)
        const stubs = w.findAllComponents({ name: 'AddToShoppingDialog' })
        expect(stubs.length, 'AddToShoppingDialog must be mounted').toBeGreaterThan(0)

        // Before click: closed
        expect(stubs[0].props('modelValue'), 'dialog should be closed before click').toBeFalsy()

        // Click the "Add to Shopping" list item
        const items = w.findAll('.v-list-item, li')
        const shoppingItem = items.find(el => el.text().includes('Add to Shopping'))
        expect(shoppingItem, 'Add to Shopping list item must exist').toBeDefined()
        await shoppingItem!.trigger('click')
        await w.vm.$nextTick()

        // After click the dialog must actually open (v-model = true)
        expect(stubs[0].props('modelValue'), 'AddToShoppingDialog should open (modelValue=true) after click').toBe(true)
    })
})

describe('share dialog isolation (#14)', () => {
    it('clicking Share opens RecipeShareDialog via v-model (menu item was activator="parent" nested inside the closing Actions menu)', async () => {
        const w = mountMenu({}, { context: 'card' })

        const stubs = w.findAllComponents({ name: 'RecipeShareDialog' })
        expect(stubs.length, 'RecipeShareDialog must be mounted').toBeGreaterThan(0)
        expect(stubs[0].props('modelValue'), 'dialog should be closed before click').toBeFalsy()

        const items = w.findAll('.v-list-item, li')
        const shareItem = items.find(el => el.text().includes('Share'))
        expect(shareItem, 'Share list item must exist').toBeDefined()
        await shareItem!.trigger('click')
        await w.vm.$nextTick()

        expect(stubs[0].props('modelValue'), 'RecipeShareDialog should open (modelValue=true) after click').toBe(true)
    })
})

// deleting a recipe from its menu asks first, naming it, and only a yes deletes it
describe('RecipeContextMenu delete', () => {
    beforeEach(() => {
        resetApiMock()
        confirmOpen.mockReset()
        ;(apiMock as any).apiRecipeDestroy = vi.fn().mockResolvedValue({})
        ;(apiMock as any).apiRecipeDeleteSummaryList = vi.fn().mockResolvedValue([{id: 31, protecting: 0, cascading: 0, nulling: 0, shopping: 0}])
    })

    const deleteItem = (w: ReturnType<typeof mountMenu>) => w.findAll('.v-list-item').find(i => i.text().includes('Delete'))!

    it('asks about the recipe by name, and deletes it on a yes', async () => {
        confirmOpen.mockResolvedValueOnce(true)
        const recipe = makeRecipeOverview({ id: 31, name: 'Goulash' })
        const w = mountMenu({ card_visibleMenuItems: ['edit', 'delete'] }, { recipe })

        await deleteItem(w).trigger('click')
        await flushPromises()

        expect(confirmOpen).toHaveBeenCalledWith(expect.objectContaining({ entries: [{ text: 'Goulash', subtext: 'Recipe' }], confirmColor: 'error' }))
        expect(apiMock.apiRecipeDestroy).toHaveBeenCalledWith({ id: 31 })
        expect(w.emitted('deleted')?.[0]).toEqual([31])
    })

    // a recipe others depend on (meal plans, books, ...) is deleted from the delete page, which lists them
    it('goes to the delete page instead when other things are affected', async () => {
        ;(apiMock as any).apiRecipeDeleteSummaryList = vi.fn().mockResolvedValue([{id: 31, protecting: 0, cascading: 3, nulling: 0, shopping: 0}])
        const w = mountMenu({ card_visibleMenuItems: ['edit', 'delete'] }, { recipe: makeRecipeOverview({ id: 31, name: 'Goulash' }) })
        const push = vi.spyOn((w as any).vm.$router, 'push')

        await deleteItem(w).trigger('click')
        await flushPromises()

        expect(push).toHaveBeenCalledWith({ name: 'ModelDeletePage', params: { model: 'Recipe', id: 31 } })
        expect(confirmOpen).not.toHaveBeenCalled()
        expect(apiMock.apiRecipeDestroy).not.toHaveBeenCalled()
    })

    it('reports a failed delete and does not say the recipe is gone', async () => {
        const failure = new Error('boom')
        addError.mockClear()
        confirmOpen.mockResolvedValueOnce(true)
        ;(apiMock as any).apiRecipeDestroy = vi.fn().mockRejectedValue(failure)
        const w = mountMenu({ card_visibleMenuItems: ['delete'] }, { recipe: makeRecipeOverview({ id: 31 }) })

        await deleteItem(w).trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith('DELETE_ERROR', failure)
        expect(w.emitted('deleted')).toBeUndefined()
    })

    it('keeps the recipe when the answer is no', async () => {
        confirmOpen.mockResolvedValueOnce(false)
        const w = mountMenu({ card_visibleMenuItems: ['edit', 'delete'] }, { recipe: makeRecipeOverview({ id: 31, name: 'Goulash' }) })

        await deleteItem(w).trigger('click')
        await flushPromises()

        expect(apiMock.apiRecipeDestroy).not.toHaveBeenCalled()
        expect(w.emitted('deleted')).toBeUndefined()
    })
})


describe('RecipeContextMenu duplicate and export', () => {
    const addPrepared = vi.fn()
    const original = () => ({
        id: 5, name: 'Pancakes', servings: 4,
        steps: [{id: 11, instruction: 'mix', ingredients: [{id: 21, amount: 2}, {id: 22, amount: 3}]}, {id: 12, instruction: 'fry', ingredients: [{id: 23, amount: 1}]}],
        properties: [{id: 31, propertyAmount: 7}],
    })

    beforeEach(() => {
        resetApiMock()
        addError.mockReset()
        addPrepared.mockReset()
        apiMock.apiRecipeRetrieve.mockResolvedValue(original())
        ;(apiMock as any).apiRecipeCreate = vi.fn().mockResolvedValue({id: 77})
        ;(apiMock as any).apiExportCreate = vi.fn().mockResolvedValue({})
    })
    afterEach(() => vi.restoreAllMocks())

    function menu() {
        const w = mountMenu({}, {context: 'view', recipe: {id: 5, name: 'Pancakes', steps: []}})
        const push = vi.spyOn((w as any).vm.$router, 'push').mockResolvedValue(undefined)
        const item = (title: string) => w.findAll('.v-list-item').find(i => i.text() === title)!
        const choose = async (title: string) => {
            await item(title).trigger('click')
            await flushPromises()
        }
        return {w, push, item, choose}
    }

    it('creates a copy of the fetched recipe without any of its ids, names it a copy and opens it', async () => {
        const {push, choose} = menu()

        await choose('Duplicate')

        expect(apiMock.apiRecipeRetrieve).toHaveBeenCalledWith({id: 5})
        expect((apiMock as any).apiRecipeCreate.mock.calls).toStrictEqual([[{recipe: {
            name: 'Pancakes(Copy)', servings: 4,
            steps: [{instruction: 'mix', ingredients: [{amount: 2}, {amount: 3}]}, {instruction: 'fry', ingredients: [{amount: 1}]}],
            properties: [{propertyAmount: 7}],
        }}]])
        expect(push.mock.calls).toEqual([[{name: 'RecipeViewPage', params: {id: 77}}]])
    })

    it('copies a recipe that has no properties', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue({id: 5, name: 'Toast', steps: [], properties: null})
        const {choose} = menu()

        await choose('Duplicate')

        expect((apiMock as any).apiRecipeCreate.mock.calls[0][0].recipe).toStrictEqual({name: 'Toast(Copy)', steps: [], properties: null})
    })

    it.each([
        ['fetching the recipe', 'apiRecipeRetrieve', 'FETCH_ERROR'],
        ['creating the copy', 'apiRecipeCreate', 'CREATE_ERROR'],
    ])('reports a failure in %s, stays on the page and can be tried again', async (_what, method, kind) => {
        const failure = new Error('boom')
        ;(apiMock as any)[method].mockRejectedValueOnce(failure)
        const {push, item, choose} = menu()

        await choose('Duplicate')

        expect(addError.mock.calls).toEqual([[kind, failure]])
        expect(push).not.toHaveBeenCalled()
        expect(item('Duplicate').classes()).not.toContain('v-list-item--disabled')
        await choose('Duplicate')
        expect(push).toHaveBeenCalledTimes(1)
    })

    it('exports this recipe alone and goes to the export page', async () => {
        const {push, choose} = menu()

        await choose('Export')

        expect((apiMock as any).apiExportCreate.mock.calls).toEqual([[{exportRequest: {type: 'DEFAULT', all: false, recipes: [{id: 5, name: 'Pancakes'}], customFilter: null}}]])
        expect(push.mock.calls).toEqual([[{name: 'ExportDataSettings'}]])
    })

    it('reports a failed export, stays on the page and can be tried again', async () => {
        const failure = new Error('boom')
        ;(apiMock as any).apiExportCreate.mockRejectedValueOnce(failure)
        const {push, item, choose} = menu()

        await choose('Export')

        expect(addError.mock.calls).toEqual([['CREATE_ERROR', failure]])
        expect(push).not.toHaveBeenCalled()
        expect(item('Export').classes()).not.toContain('v-list-item--disabled')
    })
})
