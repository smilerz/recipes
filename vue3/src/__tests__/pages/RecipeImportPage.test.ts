/**
 * Regression coverage for the post-import image-attach flow (C3).
 *
 * useFileApi's updateRecipeImage was removed/renamed to createRecipeImageFromUrl,
 * but RecipeImportPage still destructured and called updateRecipeImage — so
 * every URL/source import threw "updateRecipeImage is not a function" right
 * after creating the recipe, and the image was never attached (and, for the
 * single-import path, navigation never happened).
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {shallowMount, mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import * as components from 'vuetify/components'
import {createRouter, createMemoryHistory} from 'vue-router'

const {createRecipeImageFromUrlMock, apiRecipeCreateMock, doAiImportMock, addErrorMock, accessTokenListMock, accessTokenRotateMock, doAppImportMock, fromSourceMock, addMessageMock, addPreparedMessageMock, importLogMock, apiRecipeRetrieveMock} = vi.hoisted(() => ({
    apiRecipeRetrieveMock: vi.fn(),
    importLogMock: vi.fn(() => Promise.resolve({running: false, keyword: {id: 1}} as any)),
    addMessageMock: vi.fn(),
    addPreparedMessageMock: vi.fn(),
    doAppImportMock: vi.fn(),
    fromSourceMock: vi.fn(),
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
        doAppImport: doAppImportMock,
        fileApiLoading: {value: false},
    }),
}))
// useMessageStore lazily creates its store on first use, and the real store's setup
// calls useI18n() - fine when first triggered from inside a component's own setup/render,
// but these tests invoke page methods directly (bypassing Vue's instance context), so the
// real store must be mocked out rather than lazily constructed mid-test.
vi.mock('@/stores/MessageStore', async (imp) => ({
    ...(await imp<any>()),
    useMessageStore: () => ({addError: addErrorMock, addMessage: addMessageMock, addPreparedMessage: addPreparedMessageMock}),
}))
vi.mock('@/openapi', async (imp) => ({
    ...(await imp<any>()),
    ApiApi: class {
        apiRecipeCreate = apiRecipeCreateMock
        apiRecipeRetrieve = apiRecipeRetrieveMock
        apiRecipeFromSourceCreate = fromSourceMock
        apiImportLogRetrieve = importLogMock
        apiAccessTokenList = accessTokenListMock
        apiAccessTokenCreate = vi.fn().mockResolvedValue({token: 'bm'})
        apiAccessTokenRotateCreate = accessTokenRotateMock
    },
}))

import RecipeImportPage from '@/pages/RecipeImportPage.vue'
import StepIngredientSorterDialog from '@/components/dialogs/StepIngredientSorterDialog.vue'
import LinkTokenDetails from '@/components/display/LinkTokenDetails.vue'
import {ErrorMessageType, MessageType, PreparedMessage} from '@/stores/MessageStore'

function mountPage() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            {path: '/', name: 'StartPage', component: {template: '<div/>'}},
            {path: '/recipe/view/:id', name: 'RecipeViewPage', component: {template: '<div/>'}},
            {path: '/edit/:model/:id', name: 'ModelEditPage', component: {template: '<div/>'}},
        ],
    })
    const push = vi.spyOn(router, 'push')
    const wrapper = shallowMount(RecipeImportPage, {global: {plugins: [createPinia(), i18n, router]}})
    return {wrapper, push}
}

function mountPageFull() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            {path: '/', name: 'StartPage', component: {template: '<div/>'}},
            {path: '/recipe/view/:id', name: 'RecipeViewPage', component: {template: '<div/>'}},
            {path: '/edit/:model/:id', name: 'ModelEditPage', component: {template: '<div/>'}},
        ],
    })
    return mount(RecipeImportPage, {global: {plugins: [createPinia(), i18n, router]}})
}

/** an import loaded the way a user loads one: Next, type an address, Load. The page is then on its first review step */
async function loadByUrl(recipe: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
    fromSourceMock.mockReset().mockResolvedValue({recipe: {name: 'Soup', keywords: [], steps: [], ...recipe}, images: [], duplicates: [], ...extra})
    const wrapper = mountPageFull()
    const push = vi.spyOn((wrapper.vm as any).$router, 'push')
    const button = (text: string) => wrapper.findAll('button').find(b => b.text() === text)!
    const press = async (text: string) => {
        await button(text).trigger('click')
        await flushPromises()
    }
    await press('Next')
    await wrapper.get('input[type="text"]').setValue('https://example.com/soup')
    await press('Load')
    return {wrapper, push, button, press}
}

/** from the keywords step on to Import, and the recipe sent to the server */
async function importAndRead(page: Awaited<ReturnType<typeof loadByUrl>>, steps = ['Next', 'Next', 'Import']) {
    for (const text of steps) await page.press(text)
    return apiRecipeCreateMock.mock.calls.at(-1)![0].recipe
}

describe('RecipeImportPage head', () => {
    it('has the Import title, and goes back in the browser history when Back is pressed', async () => {
        const go = vi.spyOn(window.history, 'go').mockImplementation(() => {})
        const wrapper = mountPageFull()
        expect(wrapper.get('[data-test="page-title"]').text()).toBe('Import')

        await wrapper.get('[data-test="page-back"]').trigger('click')

        expect(go.mock.calls).toEqual([[-1]])
        go.mockRestore()
        wrapper.unmount()
    })
})

describe('RecipeImportPage — post-import image attach (C3)', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        createRecipeImageFromUrlMock.mockReset().mockResolvedValue({id: 7})
        apiRecipeCreateMock.mockReset().mockResolvedValue({id: 123})
    })

    it('attaches the imported recipe image via createRecipeImageFromUrl', async () => {
        const page = await loadByUrl({imageUrl: 'http://example.com/a.jpg'})
        await importAndRead(page)

        expect(createRecipeImageFromUrlMock.mock.calls).toEqual([[123, 'http://example.com/a.jpg']])
        expect(page.push).toHaveBeenCalledWith(expect.objectContaining({name: 'RecipeViewPage'}))
        page.wrapper.unmount()
    })

    it('navigates without attaching an image when the import has no imageUrl', async () => {
        const page = await loadByUrl()
        await importAndRead(page)

        expect(createRecipeImageFromUrlMock).not.toHaveBeenCalled()
        expect(page.push).toHaveBeenCalledWith(expect.objectContaining({name: 'RecipeViewPage'}))
        page.wrapper.unmount()
    })

    it('creates a RecipeImage for each selected image, first one first (becomes primary)', async () => {
        const page = await loadByUrl({}, {images: ['http://example.com/1.jpg', 'http://example.com/2.jpg']})
        const {wrapper, push} = page
        const cards = wrapper.findComponent({name: 'SourceImagePicker'}).findAll('.v-card')
        await cards[0]!.trigger('click')
        await cards[1]!.trigger('click')
        await importAndRead(page, ['Next', 'Next', 'Next', 'Import'])

        // one create per selected URL, in selection order — the first-created is primary (backend auto)
        expect(createRecipeImageFromUrlMock).toHaveBeenCalledTimes(2)
        expect(createRecipeImageFromUrlMock.mock.calls[0]).toEqual([123, 'http://example.com/1.jpg'])
        expect(createRecipeImageFromUrlMock.mock.calls[1]).toEqual([123, 'http://example.com/2.jpg'])
        expect(push).toHaveBeenCalledWith(expect.objectContaining({name: 'RecipeViewPage'}))
    })
})

describe('RecipeImportPage bookmarklet step', () => {
    async function openBookmarkletStep() {
        const wrapper = mountPageFull()
        const vm = wrapper.vm as any
        vm.importType = 'bookmarklet'
        vm.stepper = 'bookmarklet'
        await flushPromises()
        return wrapper
    }

    it('lists three steps, numbered by the list and not by their text', async () => {
        const wrapper = await openBookmarkletStep()
        const steps = wrapper.findAll('ol > li')

        expect(steps).toHaveLength(3)
        for (const step of steps) expect(step.text()).not.toMatch(/^\d+\./)
        expect(steps.map(step => step.text().match(/BookmarkletHelp\d/)?.[0])).toEqual(['BookmarkletHelp1', 'BookmarkletHelp2', 'BookmarkletHelp3'])
        wrapper.unmount()
    })

    it('puts the button to drag inside the first step, not in a step of its own', async () => {
        const wrapper = await openBookmarkletStep()
        const steps = wrapper.findAll('ol > li')

        expect(steps[0].find('.v-btn').exists()).toBe(true)
        expect(steps[0].get('.v-btn').text()).toBe('ImportIntoTandoor')
        expect(steps[0].get('.v-btn').attributes('href')).toMatch(/^javascript:\(function\(\)\{/)
        expect(steps[1].find('.v-btn').exists()).toBe(false)
        expect(steps[2].find('.v-btn').exists()).toBe(false)
        wrapper.unmount()
    })

    it('makes the bookmark from the current token', async () => {
        accessTokenListMock.mockResolvedValue([{id: 1, scope: 'bookmarklet', token: 'tda_bm1', created: new Date(), expires: new Date(Date.now() + 86400000)}])
        const wrapper = await openBookmarkletStep()

        expect(wrapper.find('ol .v-btn').attributes('href')).toContain('localStorage.setItem("token", "tda_bm1")')
        wrapper.unmount()
        accessTokenListMock.mockReset().mockResolvedValue([])
    })
})

describe('RecipeImportPage bookmarklet token', () => {
    const DAY = 24 * 60 * 60 * 1000
    const bookmarkToken = (id: number) => ({id, scope: 'bookmarklet', token: `tda_${id}`, created: new Date(Date.now() - DAY), expires: new Date(Date.now() + 900 * DAY)})

    beforeEach(() => {
        accessTokenListMock.mockReset().mockResolvedValue([])
        accessTokenRotateMock.mockReset()
    })
    afterEach(() => { accessTokenListMock.mockReset().mockResolvedValue([]) })

    it('says so when the token could not be loaded', async () => {
        accessTokenListMock.mockRejectedValue(new Error('nope'))
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        addErrorMock.mockClear()

        mountPage()
        await flushPromises()

        expect(addErrorMock).toHaveBeenCalled()
        error.mockRestore()
    })

    it('puts the replacement into the bookmark once the token has been replaced', async () => {
        accessTokenListMock.mockResolvedValue([bookmarkToken(1)])
        accessTokenRotateMock.mockResolvedValue(bookmarkToken(2))
        const wrapper = mountPageFull()
        ;(wrapper.vm as any).importType = 'bookmarklet'
        ;(wrapper.vm as any).stepper = 'bookmarklet'
        await flushPromises()

        wrapper.findComponent(LinkTokenDetails).vm.$emit('rotate', 7)
        await flushPromises()

        expect(accessTokenRotateMock).toHaveBeenCalledWith({id: 1, accessTokenRotate: {graceDays: 7}})
        expect(wrapper.get('ol .v-btn').attributes('href')).toContain('localStorage.setItem("token", "tda_2")')
        wrapper.unmount()
    })

    it('says so when the token could not be replaced, and keeps the current one', async () => {
        accessTokenListMock.mockResolvedValue([bookmarkToken(1)])
        accessTokenRotateMock.mockRejectedValue(new Error('nope'))
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        addErrorMock.mockClear()
        const {wrapper} = mountPage()
        await flushPromises()

        await (wrapper.vm as any).replaceBookmarkletToken(0)

        expect(addErrorMock).toHaveBeenCalled()
        expect((wrapper.vm as any).bookmarkletContent).toContain('"tda_1"')
        error.mockRestore()
    })
})

/**
 * #12: per-step split/merge controls in the import review step editor.
 *
 * handleSplitStep replaces a broken inline template call - splitStep(s, '\n') was invoked
 * with the step object where the utility expects the steps ARRAY as its first argument
 * (signature: splitStep(steps, step, split_character)), so clicking "Split" on an
 * individual step threw immediately (s.findIndex is not a function). mergeStep already
 * merged a step with the next one correctly but had no UI control wired to it at all.
 */
describe('RecipeImportPage step split/merge (#12)', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        apiRecipeCreateMock.mockReset().mockResolvedValue({id: 1})
    })

    function stepsFixture() {
        return [
            {instruction: 'chop\nonions', ingredients: [{amount: 1, food: {name: 'onion'}, unit: null, note: '', originalText: '1 onion'}]},
            {instruction: 'boil water', ingredients: [{amount: 2, food: {name: 'water'}, unit: null, note: '', originalText: '2 cups water'}]},
            {instruction: 'combine', ingredients: []},
        ]
    }

    // the step editor, with the three steps of the fixture
    async function openStepEditor() {
        const page = await loadByUrl({steps: stepsFixture()})
        await page.press('Next')
        return page
    }

    // opens the menu of the step at the index and picks the entry, by its data-test or its text
    async function chooseInStepMenu({wrapper}: Awaited<ReturnType<typeof openStepEditor>>, stepIndex: number, entry: string) {
        // a step's menu button follows its number chip; its ingredients have menu buttons of their own
        await wrapper.findAll('.v-chip + .v-btn.float-right')[stepIndex].trigger('click')
        await flushPromises()
        await wrapper.findAllComponents(components.VListItem).find(item => item.attributes('data-test') === entry || item.text() === entry)!.trigger('click')
        await flushPromises()
    }

    const importedSteps = async (page: Awaited<ReturnType<typeof openStepEditor>>) => (await importAndRead(page, ['Next', 'Import'])).steps

    it('splits only the step whose Split menu entry was picked, leaving the others untouched', async () => {
        const page = await openStepEditor()
        await chooseInStepMenu(page, 0, 'Split')

        const result = await importedSteps(page)
        expect(result.map((s: any) => s.instruction)).toEqual(['chop', 'onions', 'boil water', 'combine'])
        page.wrapper.unmount()
    })

    it('merges a step with the next one from its Merge With Next menu entry', async () => {
        const page = await openStepEditor()
        await chooseInStepMenu(page, 0, 'merge-next')

        const result = await importedSteps(page)
        expect(result).toHaveLength(2)
        expect(result[0].instruction).toBe('chop\nonions\nboil water')
        expect(result[0].ingredients).toHaveLength(2)
        expect(result[1].instruction).toBe('combine')
    })

    it.each([['Merge', '.fa-minimize'], ['Split', '.fa-maximize']])('offers to undo %s all, which puts the steps back as they were', async (_, icon) => {
        const page = await openStepEditor()

        addMessageMock.mockClear()
        await page.wrapper.findAll('button').find(b => b.find(icon).exists())!.trigger('click')
        const undo = addMessageMock.mock.calls.at(-1)?.[4]
        expect(undo?.label).toBe('Undo')
        undo!.callback()

        const result = await importedSteps(page)
        expect(result.map((s: any) => s.instruction)).toEqual(['chop\nonions', 'boil water', 'combine'])
        expect(result.map((s: any) => s.ingredients.length)).toEqual([1, 1, 0])
        page.wrapper.unmount()
    })

    it('merges a step with the previous one from its Merge With Previous menu entry', async () => {
        const page = await openStepEditor()
        await chooseInStepMenu(page, 2, 'merge-previous')

        const result = await importedSteps(page)
        expect(result).toHaveLength(2)
        expect(result[0].instruction).toBe('chop\nonions')
        expect(result[1].instruction).toBe('boil water\ncombine')
    })
})

describe('RecipeImportPage step name field (#12)', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        apiRecipeCreateMock.mockReset().mockResolvedValue({id: 1})
    })

    async function openStepEditor(step: Record<string, unknown>) {
        const page = await loadByUrl({steps: [{instruction: 'chop', ingredients: [], ...step}]})
        await page.press('Next')
        return page
    }

    it('is hidden until added from the step\'s menu, then binds to the step', async () => {
        const page = await openStepEditor({})
        const {wrapper} = page
        expect(wrapper.find('[data-test="step-name-field"]').exists()).toBe(false)

        await wrapper.get('.v-chip + .v-btn.float-right').trigger('click')
        await flushPromises()
        await wrapper.findAllComponents(components.VListItem).find(item => item.attributes('data-test') === 'add-step-name')!.trigger('click')
        await flushPromises()

        const field = wrapper.find('[data-test="step-name-field"] input')
        expect(field.exists()).toBe(true)
        await field.setValue('Prep')

        expect((await importAndRead(page, ['Next', 'Import'])).steps[0].name).toBe('Prep')
        wrapper.unmount()
    })

    it('stays visible once the step already has a name, without needing to expand it', async () => {
        const {wrapper} = await openStepEditor({name: 'Prep'})

        expect(wrapper.find('[data-test="step-name-field"]').exists()).toBe(true)
        wrapper.unmount()
    })
})

// TS debt sweep found this by removing an incorrect `null` from selectedAiProvider's type: the
// function shows an error toast when no AI provider is selected/configured, but doesn't return -
// execution fell through to `selectedAiProvider.value.id!`, which would throw a real TypeError.
// The "Load" button's :disabled guard doesn't check for a missing provider either.
describe('RecipeImportPage AI import guards against no selected provider', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        doAiImportMock.mockReset()
        addErrorMock.mockReset()
    })

    it('loadRecipeFromAiImport does not throw and does not call doAiImport when no provider is selected', async () => {
        const {wrapper} = mountPage()
        ;(wrapper.vm as any).selectedAiProvider = undefined
        ;(wrapper.vm as any).aiMode = 'file'
        ;(wrapper.vm as any).image = new File(['x'], 'x.pdf')

        expect(() => (wrapper.vm as any).loadRecipeFromAiImport()).not.toThrow()
        expect(doAiImportMock).not.toHaveBeenCalled()
        expect(addErrorMock).toHaveBeenCalled()
    })
})

// The page rendered the ingredient sorter unconditionally with `importResponse.recipe!`, which is undefined until an import has
// been loaded, so Vue warned "Invalid prop: type check failed for prop 'recipe'" on every load of /recipe/import.
describe('RecipeImportPage ingredient sorter dialog', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
    })

    it('is not rendered before an import has been loaded, and Vue logs no invalid-prop warning', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const {wrapper} = mountPage()
        await flushPromises()

        expect(wrapper.findComponent(StepIngredientSorterDialog).exists()).toBe(false)
        expect(warn.mock.calls.filter(c => String(c[0]).includes('Invalid prop'))).toEqual([])
        warn.mockRestore()
    })

    it('is rendered once an import has been loaded', async () => {
        const {wrapper} = await loadByUrl({name: 'Loaded soup'})

        expect(wrapper.findComponent(StepIngredientSorterDialog).exists()).toBe(true)
        expect(wrapper.findComponent(StepIngredientSorterDialog).props('recipe')).toEqual({name: 'Loaded soup', keywords: [], steps: []})
    })
})

// Vuetify draws a step's circle from the item's `value` unless it is given an icon, and the page's values are the string ids of its
// window items ('image_chooser', 'keywords_chooser', ...), so the circles showed those words, clipped ('e_ch', 'ds_c', 'onfir').
describe('RecipeImportPage stepper header', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
    })

    async function steps(setup: (vm: any) => void = () => {}) {
        const wrapper = mountPageFull()
        setup(wrapper.vm as any)
        await flushPromises()
        const items = wrapper.findAll('.v-stepper-item')
        const result = items.map(item => ({circle: item.find('.v-stepper-item__avatar').text(), title: item.find('.v-stepper-item__title').text()}))
        wrapper.unmount()
        return result
    }

    it('numbers the steps of a URL import by their position', async () => {
        expect(await steps()).toEqual([
            {circle: '1', title: 'Type'}, {circle: '2', title: 'Import'}, {circle: '3', title: 'Image'},
            {circle: '4', title: 'Keywords'}, {circle: '5', title: 'Steps'}, {circle: '6', title: 'Save'},
        ])
    })

    it('numbers on past the Duplicate step when the import found duplicates', async () => {
        const {wrapper} = await loadByUrl({}, {duplicates: [{id: 1, name: 'Soup'}]})
        const items = wrapper.findAll('.v-stepper-item')
        expect(items.map(item => item.find('.v-stepper-item__avatar').text())).toEqual(['1', '2', '3', '4', '5', '6', '7'])
        expect(items[2]!.find('.v-stepper-item__title').text()).toBe('Duplicate')
        wrapper.unmount()
    })

    it('numbers the steps of the other import types too', async () => {
        expect((await steps(vm => { vm.importType = 'app' })).map(r => `${r.circle} ${r.title}`)).toEqual(['1 Type', '2 App', '3 File', '4 Import'])
        expect((await steps(vm => { vm.importType = 'bookmarklet' })).map(r => `${r.circle} ${r.title}`)).toEqual(['1 Type', '2 Bookmarklet'])
        expect((await steps(vm => { vm.importType = 'url-list' })).map(r => `${r.circle} ${r.title}`)).toEqual(['1 Type', '2 UrlList', '3 Import'])
    })
})

// the step's Back / Next / Import buttons are the page's footer, not a row inside the card
describe('RecipeImportPage footer', () => {
    const footer = (w: any) => w.find('.chrome-bar--bottom')
    const goTo = async (w: any, step: string) => {
        ;(w.vm as any).stepper = step
        await flushPromises()
    }

    it.each([
        ['type', ['Next']],
        ['url', ['Back', 'Load']],
        ['image_chooser', ['Back', 'Next']],
        ['app', ['Back', 'Next']],
        ['url_list_input', ['Back', 'Import']],
        ['url_list_import', ['Back', 'Reset']],
    ])('has the buttons of the "%s" step in the footer', async (step, labels) => {
        setActivePinia(createPinia())
        const w = mountPageFull()
        await goTo(w, step as string)

        expect(footer(w).findAll('button, a').map((b: any) => b.text())).toEqual(labels)
        expect(w.find('.v-stepper-actions').exists()).toBe(false)
    })

    it.each([
        ['type', 'Next', 'url'],
        ['url', 'Back', 'type'],
        ['image_chooser', 'Back', 'url'],
        ['image_chooser', 'Next', 'keywords_chooser'],
        ['app', 'Back', 'type'],
        ['app', 'Next', 'file'],
        ['url_list_input', 'Back', 'type'],
        ['url_list_import', 'Back', 'url_list_input'],
    ])('goes from the "%s" step with %s to "%s"', async (step, label, target) => {
        setActivePinia(createPinia())
        const w = mountPageFull()
        ;(w.vm as any).importResponse = {recipe: {name: 'Soup', keywords: [], steps: []}}
        await goTo(w, step)

        await footer(w).findAll('button').find((b: any) => b.text() === label)!.trigger('click')

        expect((w.vm as any).stepper).toBe(target)
        w.unmount()
    })
})

describe('RecipeImportPage repeated actions', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        doAppImportMock.mockReset().mockResolvedValue(3)
    })

    // Back from the log left the files chosen, so Import imported them a second time
    it('lets the files of a started import go', async () => {
        const {wrapper} = mountPage()
        ;(wrapper.vm as any).appImportFiles = [new File(['x'], 'recipes.zip')]

        ;(wrapper.vm as any).appImport()
        await flushPromises()

        expect((wrapper.vm as any).appImportFiles).toEqual([])
    })
})

describe('RecipeImportPage shared text', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        fromSourceMock.mockReset().mockReturnValue(new Promise(() => {}))
    })
    afterEach(() => window.history.replaceState(null, '', '/'))

    it('loads the address inside the shared text, not the whole text', async () => {
        window.history.replaceState(null, '', '/?text=' + encodeURIComponent('Try this https://example.com/soup so good'))
        mountPage()
        await flushPromises()

        expect(fromSourceMock).toHaveBeenCalledWith({recipeFromSource: {url: 'https://example.com/soup'}})
    })
})

describe('RecipeImportPage rejected app import', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        doAppImportMock.mockReset().mockResolvedValue(undefined)
    })

    it('keeps the chosen files and stays on the file step', async () => {
        addErrorMock.mockClear()
        const {wrapper} = mountPage()
        const file = new File(['x'], 'recipes.zip')
        ;(wrapper.vm as any).appImportFiles = [file]
        ;(wrapper.vm as any).stepper = 'file'

        ;(wrapper.vm as any).appImport()
        await flushPromises()

        expect((wrapper.vm as any).appImportFiles).toHaveLength(1)
        expect((wrapper.vm as any).stepper).toBe('file')
        expect(addErrorMock).toHaveBeenCalled()
        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.CREATE_ERROR, expect.any(String)]])
    })
})

describe('RecipeImportPage shared text, edge cases', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        fromSourceMock.mockReset().mockReturnValue(new Promise(() => {}))
    })
    afterEach(() => window.history.replaceState(null, '', '/'))

    it.each([
        ['Try https://example.com/soup.', 'https://example.com/soup'],
        ['(see https://example.com/soup)', 'https://example.com/soup'],
        ['https://en.wikipedia.org/wiki/Pho_(soup)', 'https://en.wikipedia.org/wiki/Pho_(soup)'],
        ['example.com/soup', 'example.com/soup'],
    ])('loads %s as %s', async (text, url) => {
        window.history.replaceState(null, '', '/?text=' + encodeURIComponent(text))
        mountPage()
        await flushPromises()

        expect(fromSourceMock).toHaveBeenCalledWith({recipeFromSource: {url}})
    })
})

describe('RecipeImportPage AI import with a provider', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        doAiImportMock.mockReset()
        addErrorMock.mockReset()
    })

    const file = new File(['x'], 'soup.pdf')

    // both a file and a text are there: the chosen mode says which one is sent
    function start(mode: 'file' | 'text') {
        const {wrapper} = mountPage()
        const vm = wrapper.vm as any
        vm.importType = 'ai'
        vm.stepper = 'url'
        vm.selectedAiProvider = {id: 9, name: 'Model'}
        vm.aiMode = mode
        vm.image = file
        vm.sourceImportText = 'two eggs'
        vm.loadRecipeFromAiImport()
        return vm
    }

    it('sends the chosen file to the chosen provider and shows loading until the answer', async () => {
        let answer!: (r: unknown) => void
        doAiImportMock.mockReturnValue(new Promise(resolve => answer = resolve))

        const vm = start('file')

        expect(doAiImportMock.mock.calls).toEqual([[9, file]])
        expect(vm.loading).toBe(true)

        answer({recipe: {name: 'Soup', keywords: [], steps: []}, images: ['http://example.com/1.jpg']})
        await flushPromises()

        expect(vm.loading).toBe(false)
        expect(vm.importResponse.recipe.name).toBe('Soup')
        expect(vm.stepper).toBe('image_chooser')
    })

    it('sends the text in text mode and skips the image step when there are no images', async () => {
        doAiImportMock.mockResolvedValue({recipe: {name: 'Eggs', keywords: [], steps: []}, images: []})

        const vm = start('text')
        await flushPromises()

        expect(doAiImportMock.mock.calls).toEqual([[9, null, 'two eggs']])
        expect(vm.stepper).toBe('keywords_chooser')
    })

    it('stays on the import step, no longer loading, when the answer is an error', async () => {
        doAiImportMock.mockResolvedValue({error: true, msg: 'The provider refused the file'})

        const vm = start('file')
        await flushPromises()

        expect(vm.loading).toBe(false)
        expect(vm.stepper).toBe('url')
        expect(vm.importResponse).toEqual({error: true, msg: 'The provider refused the file'})
    })

    it('reports a rejected request as a fetch error and stays on the import step', async () => {
        const failure = new Error('network')
        doAiImportMock.mockRejectedValue(failure)

        const vm = start('file')
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        expect(vm.stepper).toBe('url')
    })

    it('stops loading when the request is rejected', async () => {
        doAiImportMock.mockRejectedValue(new Error('network'))

        const vm = start('file')
        await flushPromises()

        expect(vm.loading).toBe(false)
    })
})

describe('RecipeImportPage create from the confirm step', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        apiRecipeCreateMock.mockReset()
        addErrorMock.mockReset()
    })

    async function openConfirm(keywords: unknown[] = []) {
        const {wrapper: w, press} = await loadByUrl({keywords})
        await press('Next')
        await press('Next')
        const importButton = () => w.findAll('.chrome-bar--bottom button').find(b => b.text() === 'Import')!
        return {w, importButton}
    }

    it('creates the recipe without the unticked keywords', async () => {
        apiRecipeCreateMock.mockReturnValue(new Promise(() => {}))
        const {w, importButton} = await openConfirm([
            {name: 'soup', label: 'soup', importKeyword: true},
            {name: 'winter', label: 'winter', importKeyword: false},
            {name: 'quick', label: 'quick', importKeyword: true},
        ])

        await importButton().trigger('click')

        expect(apiRecipeCreateMock.mock.calls[0][0].recipe.keywords.map((k: any) => k.name)).toEqual(['soup', 'quick'])
        w.unmount()
    })

    it('creates the recipe once when the Import button is pressed twice while it is being created', async () => {
        apiRecipeCreateMock.mockReturnValue(new Promise(() => {}))
        const {w, importButton} = await openConfirm()

        await importButton().trigger('click')
        await importButton().trigger('click')

        expect(apiRecipeCreateMock).toHaveBeenCalledTimes(1)
        w.unmount()
    })

    it('reports a failed create and lets Import be pressed again', async () => {
        const failure = new Error('invalid')
        apiRecipeCreateMock.mockRejectedValueOnce(failure).mockReturnValue(new Promise(() => {}))
        const {w, importButton} = await openConfirm()

        await importButton().trigger('click')
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.CREATE_ERROR, failure]])

        await importButton().trigger('click')

        expect(apiRecipeCreateMock).toHaveBeenCalledTimes(2)
        w.unmount()
    })

    it('still lists the unticked keywords after a failed create', async () => {
        apiRecipeCreateMock.mockRejectedValueOnce(new Error('invalid'))
        const {w, importButton} = await openConfirm([
            {name: 'soup', label: 'soup', importKeyword: true},
            {name: 'winter', label: 'winter', importKeyword: false},
        ])

        await importButton().trigger('click')
        await flushPromises()

        expect((w.vm as any).importResponse.recipe.keywords.map((k: any) => [k.name, k.importKeyword])).toEqual([['soup', true], ['winter', false]])
        w.unmount()
    })
})

describe('RecipeImportPage URL list import', () => {
    const urls = ['https://example.com/a', 'https://example.com/b', 'https://example.com/c']

    beforeEach(() => {
        setActivePinia(createPinia())
        addErrorMock.mockReset()
        addMessageMock.mockReset()
        addPreparedMessageMock.mockReset()
        // each recipe is named after its address, so what was created shows where it came from
        fromSourceMock.mockReset().mockImplementation(({recipeFromSource: {url}}) => Promise.resolve({recipe: {sourceUrl: url}}))
        let id = 0
        apiRecipeCreateMock.mockReset().mockImplementation(({recipe}) => Promise.resolve({id: ++id, name: recipe.sourceUrl, sourceUrl: recipe.sourceUrl}))
    })
    afterEach(() => vi.useRealTimers())

    async function importList(text: string) {
        const w = mountPageFull()
        const vm = w.vm as any
        vm.importType = 'url-list'
        await flushPromises()
        const footerButton = (label: string) => w.findAll('.chrome-bar--bottom button').find(b => b.text() === label)!
        await footerButton('Next').trigger('click')
        await flushPromises()
        await w.get('textarea').setValue(text)
        const importButton = footerButton('Import')
        // the pause between two addresses is what the fake clock controls
        vi.useFakeTimers()
        await importButton.trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        return {w, vm}
    }

    const requested = () => fromSourceMock.mock.calls.map(c => c[0].recipeFromSource.url)

    it('imports each listed address once, one every half second, and then reports success', async () => {
        const {w, vm} = await importList(urls.join('\n'))

        expect(vm.stepper).toBe('url_list_import')
        expect(requested()).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(499)
        expect(requested()).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(1)
        expect(requested()).toHaveLength(2)
        expect(addPreparedMessageMock).not.toHaveBeenCalled()

        await vi.advanceTimersByTimeAsync(1000)

        expect([...requested()].sort()).toEqual(urls)
        expect(apiRecipeCreateMock.mock.calls.map(c => c[0].recipe.sourceUrl).sort()).toEqual(urls)
        for (const url of urls) expect(w.text()).toContain(url)
        expect(addPreparedMessageMock.mock.calls).toEqual([[PreparedMessage.CREATE_SUCCESS]])
        w.unmount()
    })

    it('never sends a blank line to the server', async () => {
        // the blank line comes first: the address after it is still asked for
        const {w} = await importList('   \n' + urls[0])
        await vi.advanceTimersByTimeAsync(2000)

        expect(requested()).toEqual([urls[0]])
        w.unmount()
    })

    it('stops at an address that cannot be read, names it, and keeps it and the ones not yet imported for a retry', async () => {
        fromSourceMock.mockImplementation(({recipeFromSource: {url}}) => url === urls[1]
            ? Promise.reject({response: {status: 500}})
            : Promise.resolve({recipe: {sourceUrl: url}}))
        const {w, vm} = await importList(urls.join('\n'))
        await vi.advanceTimersByTimeAsync(2000)

        const imported = apiRecipeCreateMock.mock.calls.map(c => c[0].recipe.sourceUrl)
        expect(imported).not.toContain(urls[1])
        expect(vm.stepper).toBe('url_list_input')
        const kept = vm.urlListImportInput.split('\n')
        expect(kept[0]).toBe(urls[1])
        expect([...kept, ...imported].sort()).toEqual(urls)
        expect(addMessageMock.mock.calls).toEqual([[MessageType.WARNING, 'ErrorUrlListImport', 8000, urls[1]]])
        w.unmount()
    })

    it('shows the rate limit message when the server refuses for too many requests', async () => {
        const refusal = {response: {status: 429}}
        fromSourceMock.mockRejectedValue(refusal)
        const {w} = await importList(urls[0])

        expect(addPreparedMessageMock.mock.calls).toEqual([[PreparedMessage.RATE_LIMIT, refusal]])
        expect(addMessageMock).not.toHaveBeenCalled()
        w.unmount()
    })

    it('carries on with the other addresses when one recipe cannot be created', async () => {
        apiRecipeCreateMock.mockImplementation(({recipe}) => recipe.sourceUrl === urls[1]
            ? Promise.reject(new Error('invalid'))
            : Promise.resolve({id: urls.indexOf(recipe.sourceUrl) + 1, name: recipe.sourceUrl}))
        const {w, vm} = await importList(urls.join('\n'))
        await vi.advanceTimersByTimeAsync(2000)

        expect([...requested()].sort()).toEqual(urls)
        expect(vm.urlListImportedRecipes.map((r: any) => r.name).sort()).toEqual([urls[0], urls[2]])
        w.unmount()
    })

    it('imports in the order listed, past blank lines and a trailing newline', async () => {
        const {w, vm} = await importList(`${urls[0]}\n\n${urls[1]}\n   \n${urls[2]}\n`)
        await vi.advanceTimersByTimeAsync(5000)

        expect(requested()).toEqual(urls)
        expect(vm.urlListImportInput).toBe(urls.join('\n'))
        expect(addPreparedMessageMock.mock.calls).toEqual([[PreparedMessage.CREATE_SUCCESS]])
        w.unmount()
    })

    it('keeps the rest in the order listed when an address cannot be read', async () => {
        fromSourceMock.mockImplementation(({recipeFromSource: {url}}) => url === urls[1]
            ? Promise.reject({response: {status: 500}})
            : Promise.resolve({recipe: {sourceUrl: url}}))
        const {w, vm} = await importList(urls.join('\n'))
        await vi.advanceTimersByTimeAsync(2000)

        expect(vm.urlListImportInput).toBe(`${urls[1]}\n${urls[2]}`)
        w.unmount()
    })

    it('names the address and goes back to the list when the server cannot be reached', async () => {
        fromSourceMock.mockRejectedValue(new TypeError('network'))
        const {w, vm} = await importList(urls[0])

        expect(vm.stepper).toBe('url_list_input')
        expect(addMessageMock.mock.calls).toEqual([[MessageType.WARNING, 'ErrorUrlListImport', 8000, urls[0]]])
        w.unmount()
    })

    it('does not start a second import over one still running', async () => {
        const {w, vm} = await importList(urls.join('\n'))

        vm.doListImport()
        await vi.advanceTimersByTimeAsync(5000)

        expect(requested()).toEqual(urls)
        expect(vm.urlListImportedRecipes).toHaveLength(3)
        w.unmount()
    })

    it('stays busy until the last address is done', async () => {
        const {w, vm} = await importList(urls.join('\n'))
        await vi.advanceTimersByTimeAsync(500)

        expect(vm.loading).toBe(true)

        await vi.advanceTimersByTimeAsync(5000)
        expect(vm.loading).toBe(false)
        w.unmount()
    })

    // a link shared from a Tandoor is saved by the request itself, which then answers with the id and no recipe
    const firstIsSharedLink = () => fromSourceMock.mockImplementation(({recipeFromSource: {url}}) => url === urls[0]
        ? Promise.resolve({recipeId: 50})
        : Promise.resolve({recipe: {sourceUrl: url}}))

    it('lists and counts a recipe the request saved itself', async () => {
        firstIsSharedLink()
        apiRecipeRetrieveMock.mockReset().mockResolvedValue({id: 50, name: 'Shared soup'})
        const {w, vm} = await importList(urls.join('\n'))
        await vi.advanceTimersByTimeAsync(5000)

        expect(apiRecipeRetrieveMock.mock.calls).toEqual([[{id: 50}]])
        expect(vm.urlListImportedRecipes.map((r: any) => r.name)).toEqual(['Shared soup', urls[1], urls[2]])
        expect(w.text()).toContain('3 / 3')
        w.unmount()
    })

    it('goes on, and says so, when a recipe the request saved cannot be read back', async () => {
        firstIsSharedLink()
        const failure = new Error('gone')
        apiRecipeRetrieveMock.mockReset().mockRejectedValue(failure)
        const {w, vm} = await importList(urls.join('\n'))
        await vi.advanceTimersByTimeAsync(5000)

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        expect(vm.urlListImportedRecipes.map((r: any) => r.name)).toEqual([urls[1], urls[2]])
        expect(addPreparedMessageMock.mock.calls).toEqual([[PreparedMessage.CREATE_SUCCESS]])
        expect(vm.loading).toBe(false)
        w.unmount()
    })

    it('goes on past an address that answers with a saved recipe', async () => {
        fromSourceMock.mockImplementation(({recipeFromSource: {url}}) => url === urls[0]
            ? Promise.resolve({recipeId: 5})
            : Promise.resolve({recipe: {sourceUrl: url}}))
        const {w} = await importList(urls.join('\n'))
        await vi.advanceTimersByTimeAsync(5000)

        expect(requested()).toEqual(urls)
        expect(apiRecipeCreateMock).toHaveBeenCalledTimes(2)
        expect(addPreparedMessageMock.mock.calls).toEqual([[PreparedMessage.CREATE_SUCCESS]])
        w.unmount()
    })

    it('stops at an address that gives neither a recipe nor an id', async () => {
        fromSourceMock.mockResolvedValue({error: true})
        const {w, vm} = await importList(urls.join('\n'))
        await vi.advanceTimersByTimeAsync(5000)

        expect(vm.stepper).toBe('url_list_input')
        expect(vm.loading).toBe(false)
        w.unmount()
    })

    it('says which recipe could not be created, and claims no success when none was', async () => {
        const failure = new Error('invalid')
        apiRecipeCreateMock.mockRejectedValue(failure)
        const {w} = await importList(urls[0])
        await vi.advanceTimersByTimeAsync(2000)

        expect(addErrorMock).toHaveBeenCalledWith(ErrorMessageType.CREATE_ERROR, failure)
        expect(addPreparedMessageMock).not.toHaveBeenCalled()
        w.unmount()
    })
})

describe('RecipeImportPage URL import, as a user does it', () => {
    let wrapper: ReturnType<typeof mountPageFull>

    beforeEach(() => {
        setActivePinia(createPinia())
        fromSourceMock.mockReset().mockResolvedValue({recipe: {name: 'Soup', steps: [], keywords: []}, images: [], duplicates: []})
        apiRecipeCreateMock.mockReset().mockResolvedValue({id: 77})
        createRecipeImageFromUrlMock.mockReset().mockResolvedValue({})
    })

    afterEach(() => wrapper.unmount())

    const button = (text: string) => wrapper.findAll('button').filter(b => b.text() === text)
    const press = async (text: string) => {
        expect(button(text), `one ${text} button`).toHaveLength(1)
        await button(text)[0]!.trigger('click')
        await flushPromises()
    }

    it('takes a typed address through every step to the created recipe', async () => {
        wrapper = mountPageFull()
        const push = vi.spyOn((wrapper.vm as any).$router, 'push')

        await press('Next')
        expect(button('Load')[0]!.attributes('disabled')).toBeDefined()
        await wrapper.get('input[type="text"]').setValue('https://example.com/soup')
        await press('Load')
        expect(fromSourceMock.mock.calls).toEqual([[{recipeFromSource: {url: 'https://example.com/soup'}}]])

        // no images found, so the keywords come next
        await press('Next')
        await press('Next')
        expect(apiRecipeCreateMock).not.toHaveBeenCalled()
        await press('Import')

        expect(apiRecipeCreateMock.mock.calls.map(c => c[0].recipe.name)).toEqual(['Soup'])
        expect(push.mock.calls).toEqual([[{name: 'RecipeViewPage', params: {id: 77}}]])
    })
})

describe('RecipeImportPage app import log', () => {
    const file = new File(['x'], 'recipes.zip')
    let wrapper: ReturnType<typeof mountPage>['wrapper']

    beforeEach(() => {
        vi.useFakeTimers()
        doAppImportMock.mockReset().mockResolvedValue(3)
        addErrorMock.mockReset()
        importLogMock.mockReset()
    })

    afterEach(() => {
        wrapper.unmount()
        vi.useRealTimers()
        importLogMock.mockReset().mockResolvedValue({running: false, keyword: {id: 1}})
    })

    async function startImport() {
        wrapper = mountPage().wrapper
        const vm = wrapper.vm as any
        vm.importApp = 'PAPRIKA'
        vm.appImportDuplicates = true
        vm.appImportMealPlans = false
        vm.appImportFiles = [file]
        vm.appImport()
        await flushPromises()
        return vm
    }

    it('sends the files with the chosen options, then reads the log once a second until the import has finished', async () => {
        importLogMock.mockResolvedValueOnce({running: true, msg: 'one'}).mockResolvedValueOnce({running: true, msg: 'two'}).mockResolvedValue({running: false, msg: 'done'})

        const vm = await startImport()

        expect(doAppImportMock.mock.calls).toEqual([[[file], 'PAPRIKA', true, false, true, false]])
        expect(vm.stepper).toBe('import_log')
        expect(importLogMock.mock.calls).toEqual([[{id: 3}]])
        expect(vm.appImportLog.msg).toBe('one')

        await vi.advanceTimersByTimeAsync(999)
        expect(importLogMock).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(1)
        expect(vm.appImportLog.msg).toBe('two')
        await vi.advanceTimersByTimeAsync(5000)

        expect(importLogMock.mock.calls).toEqual([[{id: 3}], [{id: 3}], [{id: 3}]])
        expect(vm.appImportLog.msg).toBe('done')
        expect(addErrorMock).not.toHaveBeenCalled()
    })

    it('stops reading the log when the page is left', async () => {
        importLogMock.mockResolvedValue({running: true})
        await startImport()

        wrapper.unmount()
        await vi.advanceTimersByTimeAsync(60000)

        expect(importLogMock).toHaveBeenCalledTimes(1)
        // afterEach unmounts once more
        wrapper = mountPage().wrapper
    })

    it('reads only the log of the latest import, and shows nothing of the one before', async () => {
        importLogMock.mockResolvedValue({running: true, msg: 'first'})
        const vm = await startImport()
        doAppImportMock.mockResolvedValue(4)
        importLogMock.mockReset().mockReturnValue(new Promise(() => {}))

        vm.stepper = 'file'
        vm.appImportFiles = [file]
        vm.appImport()
        await flushPromises()
        await vi.advanceTimersByTimeAsync(5000)

        expect(importLogMock.mock.calls).toEqual([[{id: 4}]])
        expect(vm.appImportLog).toBeNull()
    })

    it('reads the log less often the longer the import runs', async () => {
        importLogMock.mockResolvedValue({running: true})
        await startImport()
        await vi.advanceTimersByTimeAsync(1000)
        expect(importLogMock).toHaveBeenCalledTimes(2)

        await vi.advanceTimersByTimeAsync(1000)
        expect(importLogMock).toHaveBeenCalledTimes(2)
        await vi.advanceTimersByTimeAsync(500)
        expect(importLogMock).toHaveBeenCalledTimes(3)
    })

    it('says so when the log cannot be read', async () => {
        const failure = new Error('gone')
        importLogMock.mockRejectedValue(failure)

        await startImport()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
    })

    it('says so, and stops asking, when the log cannot be read part way through', async () => {
        const failure = new Error('gone')
        importLogMock.mockResolvedValueOnce({running: true, msg: 'one'}).mockRejectedValue(failure)

        await startImport()
        await vi.advanceTimersByTimeAsync(5000)

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        expect(importLogMock).toHaveBeenCalledTimes(2)
    })
})

describe('RecipeImportPage source that cannot be loaded', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        addErrorMock.mockReset()
    })

    async function load(body: object) {
        fromSourceMock.mockReset().mockRejectedValue({response: {json: () => Promise.resolve(body)}})
        const {wrapper} = mountPage()
        const vm = wrapper.vm as any
        vm.stepper = 'url'
        vm.loadRecipeFromUrl({url: 'https://example.com/x'})
        expect(vm.loading).toBe(true)
        await flushPromises()
        expect(vm.loading).toBe(false)
        expect(vm.stepper).toBe('url')
        return vm
    }

    it('keeps the reason the server gives for the import step to show', async () => {
        const vm = await load({error: true, msg: 'No usable data'})

        expect(vm.importResponse).toEqual({error: true, msg: 'No usable data'})
        expect(addErrorMock).not.toHaveBeenCalled()
    })

    it('reports any other refusal as a fetch error', async () => {
        const vm = await load({detail: 'nope'})

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, {detail: 'nope'}]])
        expect(vm.importResponse).toEqual({})
    })
})

describe('RecipeImportPage pressing Enter twice, and a server that cannot be reached', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        addErrorMock.mockReset()
        doAiImportMock.mockReset()
        fromSourceMock.mockReset()
    })
    afterEach(() => window.history.replaceState(null, '', '/'))

    function aiPage() {
        const {wrapper} = mountPage()
        const vm = wrapper.vm as any
        vm.importType = 'ai'
        vm.stepper = 'url'
        vm.selectedAiProvider = {id: 9, name: 'Model'}
        vm.aiMode = 'text'
        vm.sourceImportText = 'two eggs'
        return vm
    }

    it('sends one AI import while the first is unanswered, and another once it has answered', async () => {
        let fail!: (e: unknown) => void
        doAiImportMock.mockReturnValueOnce(new Promise((_, reject) => fail = reject)).mockResolvedValue({error: true, msg: 'no'})
        const vm = aiPage()

        vm.loadRecipeFromAiImport()
        vm.loadRecipeFromAiImport()
        expect(doAiImportMock).toHaveBeenCalledTimes(1)

        fail(new Error('network'))
        await flushPromises()
        vm.loadRecipeFromAiImport()
        await flushPromises()
        vm.loadRecipeFromAiImport()

        expect(doAiImportMock).toHaveBeenCalledTimes(3)
    })

    it('asks for an address once while the first request is unanswered, and again once it has answered', async () => {
        let answer!: (r: unknown) => void
        fromSourceMock.mockReturnValueOnce(new Promise(resolve => answer = resolve)).mockReturnValue(new Promise(() => {}))
        const vm = mountPage().wrapper.vm as any

        vm.loadRecipeFromUrl({url: 'https://example.com/x'})
        vm.loadRecipeFromUrl({url: 'https://example.com/x'})
        expect(fromSourceMock).toHaveBeenCalledTimes(1)

        answer({error: true, recipe: null})
        await flushPromises()
        vm.loadRecipeFromUrl({url: 'https://example.com/x'})

        expect(fromSourceMock).toHaveBeenCalledTimes(2)
    })

    it('loads the address in the shared text when the share also has a url', async () => {
        fromSourceMock.mockReturnValue(new Promise(() => {}))
        window.history.replaceState(null, '', '/?url=' + encodeURIComponent('https://example.com/a') + '&text=' + encodeURIComponent('see https://example.com/b'))

        mountPage()
        await flushPromises()

        expect(fromSourceMock.mock.calls).toEqual([[{recipeFromSource: {url: 'https://example.com/b'}}]])
    })

    it('loads the url of the share when the shared text holds no address', async () => {
        fromSourceMock.mockReturnValue(new Promise(() => {}))
        window.history.replaceState(null, '', '/?url=' + encodeURIComponent('https://example.com/a') + '&text=' + encodeURIComponent('a good soup'))

        mountPage()
        await flushPromises()

        expect(fromSourceMock.mock.calls).toEqual([[{recipeFromSource: {url: 'https://example.com/a'}}]])
    })

    it.each([
        ['the server cannot be reached', new TypeError('network')],
        ['the refusal is not JSON', {response: {json: () => Promise.reject(new SyntaxError('<html>'))}}],
    ])('says so when %s, and can be tried again', async (_name, failure) => {
        fromSourceMock.mockRejectedValue(failure)
        const vm = mountPage().wrapper.vm as any

        vm.loadRecipeFromUrl({url: 'https://example.com/x'})
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        expect(vm.loading).toBe(false)
        vm.loadRecipeFromUrl({url: 'https://example.com/x'})
        expect(fromSourceMock).toHaveBeenCalledTimes(2)
    })
})
