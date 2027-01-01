import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, type PiniaPlugin } from 'pinia'
import { reactive } from 'vue'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { setTestDisplay } from '@/__tests__/testDisplay'
import RecipeQuickActionBar from '@/components/display/RecipeQuickActionBar.vue'
import StepIngredientsSheet from '@/components/display/StepIngredientsSheet.vue'
import { makeRecipe, makeStep, makeIngredient, makeFood, makeUnit, makeKeyword, makeUserPreference, makeSpace } from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

const wakeLock = vi.hoisted(() => ({ request: vi.fn(), release: vi.fn() }))
vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
        useWakeLock: () => wakeLock,
    }
})

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({ value: false }),
}))

// Mock cookie for useFileApi
vi.mock('@/utils/cookie', () => ({
    getCookie: () => 'test-csrf-token',
}))

// useMessageStore lazily creates its store on first use, and the real store's setup calls
// useI18n() - fine when first triggered from a component's own setup/render, but tests that
// invoke page methods directly (bypassing Vue's instance context) need the real store mocked out.
const { addErrorMock } = vi.hoisted(() => ({ addErrorMock: vi.fn() }))
vi.mock('@/stores/MessageStore', async (imp) => ({
    ...(await imp<any>()),
    useMessageStore: () => ({ addError: addErrorMock, addMessage: vi.fn(), addPreparedMessage: vi.fn() }),
}))

import RecipeView from '@/components/display/RecipeView.vue'
import ImageLightbox from '@/components/display/ImageLightbox.vue'

describe('RecipeView', () => {
    beforeEach(() => {
        resetApiMock()
    })

    function mountRecipeView(recipe = makeRecipe({
        id: 1,
        name: 'Test Recipe',
        servings: 4,
        steps: [makeStep({ ingredients: [makeIngredient()] })],
    }), messages: Record<string, string> = {}) {
        const prePopulate: PiniaPlugin = ({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
                store.activeSpace = makeSpace() as any
            }
        }
        const pinia = createPinia()
        pinia.use(prePopulate)

        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: messages }, missingWarn: false, fallbackWarn: false })
        const router = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/', name: 'StartPage', component: { template: '<div/>' } },
                { path: '/recipe/:id', name: 'RecipeViewPage', component: { template: '<div/>' } },
                { path: '/edit/:model/:id?', name: 'ModelEditPage', component: { template: '<div/>' } },
            ],
        })

        return mount(RecipeView, {
            props: { modelValue: recipe, servings: undefined },
            global: {
                plugins: [pinia, i18n, router],
                stubs: {
                    StepsOverview: { template: '<div class="stub-steps-overview"/>' },
                    RecipeActivity: { template: '<div class="stub-recipe-activity"/>' },
                    RecipeContextMenu: { template: '<div class="stub-context-menu"/>' },
                    KeywordsBar: { template: '<div class="stub-keywords"/>' },
                    KeywordsComponent: { props: ['keywords'], template: '<div class="stub-keywords">{{ (keywords ?? []).map(k => k.name).join() }}</div>' },
                    RecipeImage: { template: '<div class="stub-recipe-image"/>' },
                    ExternalRecipeViewer: { template: '<div class="stub-external-viewer"/>' },
                    // (has the ingredient column where the real one has: when the step has ingredients and shows them)
                    StepView: { props: ['ingredientFactor', 'modelValue'], emits: ['scale'], template: '<div class="stub-step-view" :data-factor="ingredientFactor" :data-step="modelValue?.id"><div v-if="modelValue?.ingredients?.length && modelValue?.showIngredientsTable" class="step-ingredients"><div v-for="i in modelValue.ingredients" :key="i.id" data-test="ingredient-item"/></div></div>' },
                    PropertyView: { template: '<div class="stub-property-view"/>' },
                    PrivateRecipeBadge: { template: '<div class="stub-private-badge"/>' },
                    ModelSelect: { template: '<div class="stub-model-select"/>' },
                    NumberScalerDialog: { template: '<div class="stub-number-scaler"/>' },
                    RecipeScalingDialog: { template: '<div class="stub-scaling-dialog"/>' },
                    AddToShoppingDialog: { template: '<div class="stub-add-to-shopping"/>' },
                    RecipeShareDialog: { template: '<div class="stub-share-dialog"/>' },
                    AiActionButton: { template: '<div class="stub-ai-button"/>' },
                },
            },
        })
    }

    // the servings dialog was titled with the English word "Servings" written into the template, whatever the language
    it.each([['desktop', 0], ['mobile', 9999]])('titles the servings dialog from the translation on %s', async (_layout, breakpoint) => {
        setTestDisplay({ mobileBreakpoint: breakpoint })
        const wrapper = mountRecipeView(undefined, { Servings: 'Portionen' })
        await flushPromises()

        const dialogs = wrapper.findAll('.stub-scaling-dialog')

        expect(dialogs.length).toBeGreaterThan(0)
        for (const dialog of dialogs) expect(dialog.attributes('title')).toBe('Portionen')
        wrapper.unmount()
    })

    it('displays recipe name', async () => {
        const wrapper = mountRecipeView()
        await flushPromises()
        expect(wrapper.text()).toContain('Test Recipe')
        setTestDisplay({ mobileBreakpoint: 0 })
        expect(mountRecipeView().get('h1').text()).toBe('Test Recipe')
    })

    it('displays recipe description when present', async () => {
        const recipe = makeRecipe({ name: 'Cookies', description: 'Delicious homemade cookies' })
        const wrapper = mountRecipeView(recipe)
        await flushPromises()
        expect(wrapper.text()).toContain('Delicious homemade cookies')
        setTestDisplay({ mobileBreakpoint: 0 })
        expect(mountRecipeView(recipe).get('p > i').text()).toBe('Delicious homemade cookies')
    })

    it('displays working and waiting time', async () => {
        const recipe = makeRecipe({ workingTime: 30, waitingTime: 60 })
        const wrapper = mountRecipeView(recipe)
        await flushPromises()
        expect(wrapper.text()).toContain('30')
        expect(wrapper.text()).toContain('60')
        // each time sits in the column of its own icon
        setTestDisplay({ mobileBreakpoint: 0 })
        const desktop = mountRecipeView(recipe)
        const column = (icon: string) => desktop.findAll('.v-col').find(c => c.find(icon).exists() && !c.find('.v-col').exists())!.text()
        expect(column('.fa-cogs')).toContain('30')
        expect(column('.fa-cogs')).not.toContain('60')
        expect(column('.fa-hourglass-half')).toContain('60')
        expect(column('.fa-hourglass-half')).not.toContain('30')
    })

    it.each([['phone', {}], ['desktop', {mobileBreakpoint: 0}]])('shows no chip for a time of zero on a %s', async (_name, display) => {
        setTestDisplay(display)
        const wrapper = mountRecipeView(makeRecipe({ workingTime: 0, waitingTime: 60 }))
        await flushPromises()

        expect(wrapper.find('.fa-cogs').exists()).toBe(false)
        expect(wrapper.find('.fa-hourglass-half').exists()).toBe(true)

        const none = mountRecipeView(makeRecipe({ workingTime: 30, waitingTime: 0 }))
        await flushPromises()
        expect(none.find('.fa-cogs').exists()).toBe(true)
        expect(none.find('.fa-hourglass-half').exists()).toBe(false)
    })

    it('renders step views for each step', async () => {
        const recipe = makeRecipe({
            steps: [makeStep({ id: 1 }), makeStep({ id: 2 })],
        })
        const wrapper = mountRecipeView(recipe)
        await flushPromises()
        expect(wrapper.findAll('.stub-step-view').length).toBe(2)
        expect(wrapper.findAll('.stub-step-view').map(s => s.attributes('data-step'))).toEqual(['1', '2'])
    })

    // D03: scaling by ingredient from a per-step view must re-scale the recipe. RecipeView handled
    // @scale on StepsOverview but not on StepView, so step-view scaling was silently dropped.
    it('scales the recipe when a step view emits @scale (D03)', async () => {
        const recipe = makeRecipe({ id: 1, servings: 4, steps: [makeStep({ ingredients: [makeIngredient()] })] })
        const wrapper = mountRecipeView(recipe)
        await flushPromises()

        const stepView = wrapper.findComponent('.stub-step-view')
        expect(stepView.attributes('data-factor')).toBe('1') // base factor (servings 4 / recipe 4)

        ;(stepView as any).vm.$emit('scale', 2) // e.g. doubling an ingredient's amount
        await flushPromises()

        // servings -> 4 * 2 = 8, so ingredientFactor -> 2
        expect(stepView.attributes('data-factor')).toBe('2')
    })

    it('renders keywords when present', async () => {
        const recipe = makeRecipe({
            keywords: [makeKeyword({ name: 'Italian' })],
        })
        const wrapper = mountRecipeView(recipe)
        await flushPromises()
        expect(wrapper.find('.stub-keywords').exists()).toBe(true)
        expect(wrapper.find('.stub-keywords').text()).toBe('Italian')
    })

    // Hero image click must open the lightbox at the PRIMARY image's actual position in
    // recipe.images, not hardcoded index 0 - the primary image isn't guaranteed to be gallery
    // position 0 since `order` is an independent, user-reorderable field.
    it('opens the lightbox at the primary image\'s index, not always 0', async () => {
        const recipe = makeRecipe({
            id: 1,
            image: 'https://example.com/primary.jpg',
            images: [
                { id: 1, recipe: 1, file: 'https://example.com/secondary.jpg', order: 0, isPrimary: false, createdBy: 1, createdAt: new Date('2026-01-01') },
                { id: 2, recipe: 1, file: 'https://example.com/primary.jpg', order: 1, isPrimary: true, createdBy: 1, createdAt: new Date('2026-01-01') },
            ],
        })
        const wrapper = mountRecipeView(recipe)
        await flushPromises()

        await wrapper.find('.stub-recipe-image').trigger('click')
        await flushPromises()

        const lightbox = wrapper.findComponent(ImageLightbox)
        expect(lightbox.props('startIndex')).toBe(1)
    })

    // TS debt sweep found this by removing an incorrect `null` from selectedAiProvider's type: like
    // RecipeImportPage's loadRecipeFromAiImport, aiConvertRecipe() had no guard for a missing AI
    // provider and fell through to `selectedAiProvider.value.id!`, which throws a real TypeError.
    it('aiConvertRecipe does not throw when no AI provider is selected/configured', async () => {
        addErrorMock.mockReset()
        const wrapper = mountRecipeView()
        await flushPromises()

        expect(() => (wrapper.vm as any).aiConvertRecipe()).not.toThrow()
        expect(addErrorMock).toHaveBeenCalled()
    })

    it('keeps the screen on by default, until the device setting is switched off', async () => {
        wakeLock.request.mockClear()
        wakeLock.release.mockClear()
        const wrapper = mountRecipeView()
        await flushPromises()
        const deviceSettings = (wrapper.vm as any).deviceSettings
        expect(deviceSettings.recipe_keepScreenOn).toBe(true)
        expect(wakeLock.request.mock.calls).toEqual([['screen']])
        expect(wakeLock.release).not.toHaveBeenCalled()

        deviceSettings.recipe_keepScreenOn = false
        await flushPromises()
        expect(wakeLock.release).toHaveBeenCalledTimes(1)

        deviceSettings.recipe_keepScreenOn = true
        await flushPromises()
        expect(wakeLock.request.mock.calls).toEqual([['screen'], ['screen']])
        wrapper.unmount()
    })
})

// #10 follow-up: a persistent icon overlay on the hero image (not a buried menu item) triggers
// the photo editor via a ref into RecipeContextMenu, since its dialog/state live there. This
// stub requires a real expose() call to work, unlike a trivial template stub - it would fail if
// RecipeView's ref wiring (or RecipeContextMenu's defineExpose) regressed.
describe('photo edit icon overlay on the hero image (#10 follow-up)', () => {
    const openPhotoEditorSpy = vi.fn()

    beforeEach(() => {
        resetApiMock()
        openPhotoEditorSpy.mockClear()
    })

    function mountAuthenticated(recipe = makeRecipe({ id: 1, name: 'Test Recipe', servings: 4, steps: [] })) {
        const prePopulate: PiniaPlugin = ({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
                store.activeSpace = makeSpace() as any
                store.isAuthenticated = true
                store.isPrintMode = false
            }
        }
        const pinia = createPinia()
        pinia.use(prePopulate)
        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { Edit_Photo: 'Edit Photo' } }, missingWarn: false, fallbackWarn: false })
        const router = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/', name: 'StartPage', component: { template: '<div/>' } },
                { path: '/recipe/:id', name: 'RecipeViewPage', component: { template: '<div/>' } },
                { path: '/edit/:model/:id?', name: 'ModelEditPage', component: { template: '<div/>' } },
                { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } },
            ],
        })

        return mount(RecipeView, {
            props: { modelValue: recipe, servings: undefined },
            global: {
                plugins: [pinia, i18n, router],
                stubs: {
                    StepsOverview: { template: '<div class="stub-steps-overview"/>' },
                    RecipeActivity: { template: '<div class="stub-recipe-activity"/>' },
                    RecipeContextMenu: {
                        setup(_, { expose }) {
                            expose({ openPhotoEditor: openPhotoEditorSpy })
                            return () => null
                        },
                    },
                    KeywordsBar: { template: '<div class="stub-keywords"/>' },
                    KeywordsComponent: { template: '<div class="stub-keywords"/>' },
                    RecipeImage: { template: '<div class="stub-recipe-image"/>' },
                    ExternalRecipeViewer: { template: '<div class="stub-external-viewer"/>' },
                    // (has the ingredient column where the real one has: when the step has ingredients and shows them)
                    StepView: { props: ['modelValue'], template: '<div class="stub-step-view"><div v-if="modelValue?.ingredients?.length && modelValue?.showIngredientsTable" class="step-ingredients"><div v-for="i in modelValue.ingredients" :key="i.id" data-test="ingredient-item"/></div></div>' },
                    PropertyView: { template: '<div class="stub-property-view"/>' },
                    PrivateRecipeBadge: { template: '<div class="stub-private-badge"/>' },
                    ModelSelect: { template: '<div class="stub-model-select"/>' },
                    NumberScalerDialog: { template: '<div class="stub-number-scaler"/>' },
                    RecipeScalingDialog: { template: '<div class="stub-scaling-dialog"/>' },
                    AddToShoppingDialog: { template: '<div class="stub-add-to-shopping"/>' },
                    RecipeShareDialog: { template: '<div class="stub-share-dialog"/>' },
                    AiActionButton: { template: '<div class="stub-ai-button"/>' },
                },
            },
        })
    }

    it('shows the edit-photo icon and calls the exposed openPhotoEditor when clicked', async () => {
        const wrapper = mountAuthenticated()
        await flushPromises()

        const icon = wrapper.find('[data-test="photo-edit-overlay-btn"]')
        expect(icon.exists()).toBe(true)

        await icon.trigger('click')
        expect(openPhotoEditorSpy).toHaveBeenCalledTimes(1)
    })

    it('hides the icon for anonymous (unauthenticated) viewers', async () => {
        const prePopulate: PiniaPlugin = ({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
                store.activeSpace = makeSpace() as any
                store.isAuthenticated = false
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
            ],
        })
        const wrapper = mount(RecipeView, {
            props: { modelValue: makeRecipe({ id: 1, name: 'Test Recipe', servings: 4, steps: [] }), servings: undefined },
            global: {
                plugins: [pinia, i18n, router],
                stubs: {
                    StepsOverview: { template: '<div/>' }, RecipeActivity: { template: '<div/>' },
                    RecipeContextMenu: { template: '<div/>' }, KeywordsBar: { template: '<div/>' },
                    KeywordsComponent: { template: '<div/>' }, RecipeImage: { template: '<div/>' },
                    ExternalRecipeViewer: { template: '<div/>' }, StepView: { template: '<div/>' },
                    PropertyView: { template: '<div/>' }, PrivateRecipeBadge: { template: '<div/>' },
                    ModelSelect: { template: '<div/>' }, NumberScalerDialog: { template: '<div/>' },
                    RecipeScalingDialog: { template: '<div/>' }, AddToShoppingDialog: { template: '<div/>' },
                    RecipeShareDialog: { template: '<div/>' }, AiActionButton: { template: '<div/>' },
                },
            },
        })
        await flushPromises()
        expect(wrapper.find('[data-test="photo-edit-overlay-btn"]').exists()).toBe(false)
    })

    // on a phone the recipe's actions leave the screen with its name row: a bar brings them back once that row has scrolled away
    it('has the action bar on a phone, watching the name row', async () => {
        setTestDisplay({ mobileBreakpoint: 9999 })
        const w = mountAuthenticated()
        await flushPromises()

        const bar = w.findComponent(RecipeQuickActionBar)
        expect(bar.exists()).toBe(true)
        expect(bar.props('target')).toBeInstanceOf(HTMLElement)
        expect(bar.props('recipe')).toMatchObject({ id: 1, name: 'Test Recipe' })
    })

    // reading a step's instructions on a phone its ingredients have scrolled out of view above: a button brings them back, in a sheet
    describe('ingredients of the current step (phone)', () => {
        const withIngredients = () => makeRecipe({
            id: 1, name: 'Test Recipe', servings: 4,
            steps: [makeStep({ ingredients: [makeIngredient({ food: makeFood({ name: 'Flour' }) })] })],
        })

        it('has a button for them, which opens the sheet', async () => {
            setTestDisplay({ mobileBreakpoint: 9999 })
            const w = mountAuthenticated(withIngredients())
            await flushPromises()
            expect(w.findComponent(StepIngredientsSheet).props('modelValue')).toBe(false)

            await w.get('[data-test="step-ingredients-button"]').trigger('click')

            expect(w.findComponent(StepIngredientsSheet).props('modelValue')).toBe(true)
            expect(w.findComponent(StepIngredientsSheet).props('steps')).toHaveLength(1)
        })

        // it is there for the reading of the steps: it does not scroll away with them, it is shown while a step is on the screen and goes after
        describe('while the steps are on the screen', () => {
            class FakeObserver {
                static instances: FakeObserver[] = []
                targets: Element[] = []
                constructor(public cb: (entries: any[]) => void, public opts?: any) { FakeObserver.instances.push(this) }
                observe(element: Element) { this.targets.push(element) }
                disconnect() {}
                unobserve() {}
            }
            beforeEach(() => {
                FakeObserver.instances = []
                vi.stubGlobal('IntersectionObserver', FakeObserver)
            })
            afterEach(() => {
                vi.unstubAllGlobals()
            })

            const shown = (w: ReturnType<typeof mountAuthenticated>) => w.get('[data-test="step-ingredients-button"]').classes().includes('scroll-peek--shown')
            // (the other observer is the band across the middle, which has a margin in %)
            const viewport = () => FakeObserver.instances.find(o => !String(o.opts?.rootMargin ?? '').includes('%'))!

            // it brings back the ingredients that have been scrolled off: until the first ones have gone it is of no use
            describe('until the first ingredients have been scrolled off', () => {
                const withTable = () => makeRecipe({
                    id: 1, name: 'Test Recipe', servings: 4,
                    steps: [makeStep({ showIngredientsTable: true, ingredients: [makeIngredient({ food: makeFood({ name: 'Flour' }) })] })],
                })
                const stepsOnScreen = (w: ReturnType<typeof mountAuthenticated>) => {
                    viewport().cb([{ target: viewport().targets[0], isIntersecting: true }])
                    return flushPromises()
                }
                const ingredientsObserver = () => FakeObserver.instances.find(o => o.targets.some(t => (t as HTMLElement).dataset?.test === 'ingredient-item'))!
                const ingredients = (state: 'above' | 'on') => ingredientsObserver().cb([{
                    isIntersecting: state === 'on',
                    boundingClientRect: state === 'above' ? { top: -300, bottom: 10 } : { top: 100, bottom: 300 },
                    rootBounds: { top: 56, bottom: 664 },
                }])

                // (not the whole list: one ingredient off the top is enough for the reader to want the others back)
                it('waits for the first ingredient only, not for the whole list', async () => {
                    setTestDisplay({ mobileBreakpoint: 9999 })
                    const w = mountAuthenticated(withTable())
                    await flushPromises()

                    const watched = ingredientsObserver().targets[0] as HTMLElement
                    expect(watched.dataset.test).toBe('ingredient-item')
                    expect(watched.classList.contains('step-ingredients')).toBe(false)
                })

                // (a step counts as in view in the lower half of the screen: once only the upper half of the screen is its end, the reader is in what follows)
                it('counts the steps in the lower half of the screen only', async () => {
                    setTestDisplay({ mobileBreakpoint: 9999 })
                    mountAuthenticated(withTable())
                    await flushPromises()

                    const margin = String(viewport().opts?.rootMargin)
                    expect(margin).toBe(`-${window.innerHeight / 2}px 0px 0px 0px`)
                })

                it('is not shown while the first ingredients are on the screen, and is once they have gone', async () => {
                    setTestDisplay({ mobileBreakpoint: 9999 })
                    const w = mountAuthenticated(withTable())
                    await flushPromises()
                    await stepsOnScreen(w)

                    ingredients('on')
                    await flushPromises()
                    expect(shown(w)).toBe(false)

                    ingredients('above')
                    await flushPromises()
                    expect(shown(w)).toBe(true)

                    ingredients('on')
                    await flushPromises()
                    expect(shown(w)).toBe(false)
                })

                // (the steps of this recipe do not show their ingredients: there is nothing to wait for)
                it('does not wait for ingredients that are not shown', async () => {
                    setTestDisplay({ mobileBreakpoint: 9999 })
                    const w = mountAuthenticated(withIngredients())
                    await flushPromises()
                    await stepsOnScreen(w)

                    expect(w.find('.step-ingredients').exists()).toBe(false)
                    expect(shown(w)).toBe(true)
                })
            })

            it('is shown while a step is on the screen, and goes when none is', async () => {
                setTestDisplay({ mobileBreakpoint: 9999 })
                const w = mountAuthenticated(withIngredients())
                await flushPromises()
                expect(shown(w)).toBe(false)

                viewport().cb([{ target: viewport().targets[0], isIntersecting: true }])
                await flushPromises()
                expect(shown(w)).toBe(true)

                viewport().cb([{ target: viewport().targets[0], isIntersecting: false }])
                await flushPromises()
                expect(shown(w)).toBe(false)
            })
        })

        it('has none on a desktop, where the ingredients sit beside the instructions', async () => {
            setTestDisplay({ mobileBreakpoint: 0 })
            const w = mountAuthenticated(withIngredients())
            await flushPromises()

            expect(w.find('[data-test="step-ingredients-button"]').exists()).toBe(false)
        })

        it('has none when no step has ingredients', async () => {
            setTestDisplay({ mobileBreakpoint: 9999 })
            const w = mountAuthenticated(makeRecipe({id: 1, servings: 4, steps: [makeStep({ingredients: []})]}))
            await flushPromises()

            expect(w.find('.stub-step-view').exists()).toBe(true)
            expect(w.find('[data-test="step-ingredients-button"]').exists()).toBe(false)
        })
    })

    it('has no action bar on a desktop, where the layout keeps its actions in view', async () => {
        setTestDisplay({ mobileBreakpoint: 0 })
        const w = mountAuthenticated()
        await flushPromises()

        expect(w.findComponent(RecipeQuickActionBar).exists()).toBe(false)
    })
})

// RecipeContextMenu refetches and emits `update:recipe` when the photo editor dialog closes, but
// RecipeView never listened for it - the hero image and thumbnail strip stayed stale until a full
// page reload even though the upload/primary-image change was saved correctly. Since `recipe` is a
// defineModel, RecipeView must apply the emitted recipe and propagate it back via update:modelValue.
describe('recipe refresh after the photo editor closes', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('applies an update:recipe from RecipeContextMenu to its own model', async () => {
        const original = makeRecipe({ id: 1, name: 'Test Recipe', servings: 4, steps: [], image: null })
        const updated = makeRecipe({ id: 1, name: 'Test Recipe', servings: 4, steps: [], image: { id: 99 } as any })

        const prePopulate: PiniaPlugin = ({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
                store.activeSpace = makeSpace() as any
                store.isAuthenticated = true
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
                { path: '/advanced-search', name: 'SearchPage', component: { template: '<div/>' } },
            ],
        })

        const wrapper = mount(RecipeView, {
            props: { modelValue: original, servings: undefined },
            global: {
                plugins: [pinia, i18n, router],
                stubs: {
                    StepsOverview: { template: '<div/>' }, RecipeActivity: { template: '<div/>' },
                    RecipeContextMenu: { name: 'RecipeContextMenu', emits: ['update:recipe'], template: '<div/>' },
                    KeywordsBar: { template: '<div/>' },
                    KeywordsComponent: { template: '<div/>' }, RecipeImage: { template: '<div/>' },
                    ExternalRecipeViewer: { template: '<div/>' }, StepView: { template: '<div/>' },
                    PropertyView: { template: '<div/>' }, PrivateRecipeBadge: { template: '<div/>' },
                    ModelSelect: { template: '<div/>' }, NumberScalerDialog: { template: '<div/>' },
                    RecipeScalingDialog: { template: '<div/>' }, AddToShoppingDialog: { template: '<div/>' },
                    RecipeShareDialog: { template: '<div/>' }, AiActionButton: { template: '<div/>' },
                },
            },
        })
        await flushPromises()

        wrapper.findComponent({ name: 'RecipeContextMenu' }).vm.$emit('update:recipe', updated)
        await flushPromises()

        expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toEqual(updated)
    })
})

describe('RecipeView servings, rating and print view', () => {
    beforeEach(() => {
        resetApiMock()
        setTestDisplay({ mobileBreakpoint: 0 })
    })

    const PASS = ['StepsOverview', 'RecipeActivity', 'RecipeContextMenu', 'RecipeImage', 'ExternalRecipeViewer', 'PropertyView', 'ModelSelect',
        'RecipeScalingDialog', 'RecipePlannedChip', 'RecipeQuickActionBar', 'KeywordsBar']

    function mountView(recipe: any, {servings, print = false}: {servings?: number, print?: boolean} = {}) {
        const pinia = createPinia()
        pinia.use(({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
                store.activeSpace = makeSpace() as any
                store.isAuthenticated = true
                store.isPrintMode = print
            }
        })
        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { Servings: 'Portions' } }, missingWarn: false, fallbackWarn: false })
        const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p(.*)*', name: 'SearchPage', component: { template: '<div/>' } }] })
        const stubs: Record<string, any> = Object.fromEntries(PASS.map(name => [name, true]))
        stubs.StepView = { props: ['ingredientFactor'], template: '<div class="stub-step-view" :data-factor="ingredientFactor"/>' }
        return mount(RecipeView, { props: { modelValue: recipe, servings }, global: { plugins: [pinia, i18n, router], stubs } })
    }
    const withStep = (over: Record<string, any> = {}) => makeRecipe({ id: 3, servings: 4, steps: [makeStep({ ingredients: [makeIngredient()] })], ...over })

    it.each([
        ['loaves', 'loaves'], ['', 'Portions'], [' None ', 'Portions'],
    ])('names the servings from the recipe\'s servings text "%s"', async (servingsText, shown) => {
        const w = mountView(withStep({ servingsText }))
        await flushPromises()

        const column = w.findAll('.v-col').find(c => c.find('.fa-sort-numeric-up').exists() && !c.find('.v-col').exists())!
        expect(column.get('.text-grey').text()).toBe(shown)
    })

    it.each([
        [4, 10, '2.5'], [0, 3, '3'],
    ])('scales the steps by the chosen servings over the recipe\'s own (%i), never dividing by zero', async (own, chosen, factor) => {
        const w = mountView(withStep({ servings: own }), { servings: chosen })
        await flushPromises()

        expect(w.get('.stub-step-view').attributes('data-factor')).toBe(factor)
    })

    it('reads the recipe again after a cook log is saved and shows its new rating', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 3, rating: 5 }))
        // the app hands the view a reactive recipe
        const w = mountView(reactive(withStep({ rating: 2 })))
        await flushPromises()
        expect(w.findComponent({ name: 'VRating' }).props('modelValue')).toBe(2)

        w.findComponent({ name: 'RecipeActivity' }).vm.$emit('cookLogSaved')
        await flushPromises()

        expect(apiMock.apiRecipeRetrieve).toHaveBeenCalledWith({ id: 3 })
        expect(w.findComponent({ name: 'VRating' }).props('modelValue')).toBe(5)
    })

    it.each([[false, true], [true, false]])('in print view %s, shows the ingredient overview and the external file: %s', async (print, shown) => {
        const w = mountView(withStep({ filePath: '/x.pdf', showIngredientOverview: true }), { print })
        await flushPromises()

        expect(w.findComponent({ name: 'StepsOverview' }).exists()).toBe(shown)
        expect(w.findComponent({ name: 'ExternalRecipeViewer' }).exists()).toBe(shown)
        expect(w.find('.stub-step-view').exists()).toBe(true)
    })
})

describe('RecipeView footer cards', () => {
    beforeEach(() => {
        resetApiMock()
        setTestDisplay({ mobileBreakpoint: 0 })
    })

    const ALL = { recipe_showFootCreatedBy: true, recipe_showFootCreatedDate: true, recipe_showFootUpdatedDate: true, recipe_showFootImportedFrom: true }

    async function mountFooter(over: Record<string, any> = {}, settings: Record<string, boolean> = ALL, isAuthenticated = true) {
        const pinia = createPinia()
        pinia.use(({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
                store.activeSpace = makeSpace() as any
                store.isAuthenticated = isAuthenticated
                Object.assign(store.deviceSettings, settings)
            }
        })
        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p(.*)*', name: 'SearchPage', component: { template: '<div/>' } }] })
        const stubs: Record<string, any> = Object.fromEntries(['StepsOverview', 'RecipeActivity', 'RecipeContextMenu', 'RecipeImage', 'ExternalRecipeViewer',
            'PropertyView', 'ModelSelect', 'RecipeScalingDialog', 'RecipePlannedChip', 'RecipeQuickActionBar', 'KeywordsBar', 'StepView'].map(name => [name, true]))
        const recipe = makeRecipe({ id: 3, sourceUrl: 'https://example.test/soup', steps: [makeStep({ ingredients: [makeIngredient()] })], ...over })
        const w = mount(RecipeView, { props: { modelValue: recipe, servings: undefined }, global: { plugins: [pinia, i18n, router], stubs } })
        await flushPromises()
        return w
    }
    const titles = (w: any) => w.find('[data-test="foot-card"]').findAll('.v-card-title').map((t: any) => t.text())

    it('has a card for who created it, when, when it changed and where it came from', async () => {
        const w = await mountFooter()

        expect(titles(w)).toEqual(['CreatedBy', 'Created', 'Updated', 'Imported_From'])
        w.unmount()
    })

    it('links the source address, in a new tab', async () => {
        const w = await mountFooter()

        const link = w.get('[data-test="foot-card"] a[target="_blank"]')
        expect(link.attributes('href')).toBe('https://example.test/soup')
        expect(link.text()).toBe('https://example.test/soup')
        w.unmount()
    })

    // an imported or typed-in source is not always an address, and a script address must not become something to click
    it.each(['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,<p>x</p>', 'Grandma\'s notebook'])('shows a source that is no web address as text, not as a link: %s', async (sourceUrl) => {
        const w = await mountFooter({ sourceUrl })

        expect(w.get('[data-test="foot-card"]').text()).toContain(sourceUrl.trim())
        expect(w.find('[data-test="foot-card"] a[target="_blank"]').exists()).toBe(false)
        w.unmount()
    })

    it.each(['http://example.test/soup', 'HTTPS://example.test/soup'])('links a web address however its scheme is written: %s', async (sourceUrl) => {
        const w = await mountFooter({ sourceUrl })

        expect(w.get('[data-test="foot-card"] a[target="_blank"]').attributes('href')).toBe(sourceUrl)
        w.unmount()
    })

    it.each([
        ['recipe_showFootCreatedBy', 'CreatedBy'],
        ['recipe_showFootCreatedDate', 'Created'],
        ['recipe_showFootUpdatedDate', 'Updated'],
        ['recipe_showFootImportedFrom', 'Imported_From'],
    ])('leaves a card out when its setting %s is off', async (setting, title) => {
        const w = await mountFooter({}, { ...ALL, [setting]: false })

        expect(titles(w)).toEqual(['CreatedBy', 'Created', 'Updated', 'Imported_From'].filter(t => t !== title))
        w.unmount()
    })

    it('has no source card for a recipe that was not imported', async () => {
        const w = await mountFooter({ sourceUrl: undefined })

        expect(titles(w)).toEqual(['CreatedBy', 'Created', 'Updated'])
        w.unmount()
    })

    it('has no footer at all when every card is off', async () => {
        const w = await mountFooter({}, { recipe_showFootCreatedBy: false, recipe_showFootCreatedDate: false, recipe_showFootUpdatedDate: false, recipe_showFootImportedFrom: false })

        expect(w.find('[data-test="foot-card"]').exists()).toBe(false)
        w.unmount()
    })

    it.each([[true, 3], [false, 0]])('makes the creator and date cards links only for a signed-in user (%s)', async (signedIn, links) => {
        const w = await mountFooter({ sourceUrl: undefined }, ALL, signedIn)

        expect(w.get('[data-test="foot-card"]').findAll('a.v-card')).toHaveLength(links)
        w.unmount()
    })
})
