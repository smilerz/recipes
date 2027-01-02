import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { createPinia, setActivePinia, type PiniaPlugin } from 'pinia'
import { useUserPreferenceStore } from '@/stores/UserPreferenceStore'
import { useShoppingStore } from '@/stores/ShoppingStore'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeMealPlan, makeRecipe, makeStep, makeIngredient, makeFood, makeFoodSimple, makeUnit, makeUserPreference, makeShoppingListEntry } from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

// MessageStore calls useI18n() at store-setup time, which requires an active component
// instance - fine when some other component warms the store first (as happens in the real
// app), but this component never does, and no prior test here exercised its success/error path
// to surface it. Mocked like other test files that hit the same gotcha (e.g. SearchPage.test.ts).
const {addPreparedMessage, addError} = vi.hoisted(() => ({addPreparedMessage: vi.fn(), addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => {
    const actual = await importOriginal<any>()
    return {
        ...actual,
        useMessageStore: () => ({
            addError,
            addPreparedMessage,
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

import RecipeShoppingPreview from '@/components/display/RecipeShoppingPreview.vue'
import {ResponseError} from '@/openapi'

describe('RecipeShoppingPreview', () => {
    let mountedWrappers: ReturnType<typeof mount>[] = []

    beforeEach(() => {
        resetApiMock()
        apiMock.apiRecipeRetrieve = vi.fn()
        apiMock.apiRecipeRelatedList = vi.fn()
        apiMock.apiShoppingListRecipeCreate = vi.fn()
        ;(apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate = vi.fn()
        ;(apiMock as any).apiShoppingListEntryCreate = vi.fn()
        ;(apiMock as any).apiShoppingListEntryDestroy = vi.fn()
        mountedWrappers = []
    })

    afterEach(() => {
        // attachTo: document.body means these don't auto-clean between tests like a
        // detached mount would - unmount explicitly so document.body queries in the next
        // test don't match leftover content from this one.
        mountedWrappers.forEach(w => w.unmount())
    })

    function mountPreview(recipe = makeRecipe({ id: 1, name: 'Cookies', servings: 4 }), extraProps: Record<string, any> = {}) {
        const prePopulate: PiniaPlugin = ({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
            }
        }
        const pinia = createPinia()
        pinia.use(prePopulate)
        setActivePinia(pinia)

        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { StepRecipeRow: 'Step {n}: {name}' } }, missingWarn: false, fallbackWarn: false })
        const router = createRouter({
            history: createMemoryHistory(),
            routes: [{ path: '/', component: { template: '<div/>' } }],
        })

        const wrapper = mount(RecipeShoppingPreview, {
            // unlike AddToShoppingDialog (a v-dialog, which teleports its content to
            // document.body), this component renders inline - attach it so document.body
            // queries still work the same way the original dialog tests relied on.
            attachTo: document.body,
            props: { recipe, ...extraProps },
            global: {
                plugins: [pinia, i18n, router],
                stubs: {
                    ModelSelect: { template: '<div class="stub-model-select"/>' },
                    // Mirror the real indicator: renders a jar only when in-inventory is truthy.
                    PantryJarIndicator: { props: ['inInventory', 'earliestExpiry'], template: '<span class="stub-jar" v-if="inInventory"/>' },
                },
            },
        })
        mountedWrappers.push(wrapper)
        return wrapper
    }

    it('mounts without error', async () => {
        const fullRecipe = makeRecipe({
            id: 1,
            steps: [makeStep({ ingredients: [makeIngredient()] })],
            servings: 4,
        })
        apiMock.apiRecipeRetrieve.mockResolvedValue(fullRecipe)
        apiMock.apiRecipeRelatedList.mockResolvedValue([])

        const wrapper = mountPreview()
        await flushPromises()

        expect(document.body.querySelectorAll('[data-test="shopping-row"]')).toHaveLength(1)
        expect(wrapper.emitted('update:servings')?.at(-1)).toEqual([4])
    })

    it('builds dialog entries from recipe ingredients', async () => {
        const ingredient = makeIngredient({ food: makeFood({ name: 'Flour' }), amount: 2, unit: makeUnit({ name: 'cups', pluralName: 'cups' }) })
        const recipe = makeRecipe({
            id: 1,
            servings: 4,
            steps: [makeStep({ ingredients: [ingredient] })],
        })
        apiMock.apiRecipeRetrieve.mockResolvedValue(recipe)
        apiMock.apiRecipeRelatedList.mockResolvedValue([])

        mountPreview()
        await flushPromises()

        expect(document.body.innerHTML).toContain('Flour')
        const row = document.body.querySelector('[data-test="shopping-row"]')!
        expect([...row.querySelectorAll('td')].slice(1).map(td => td.textContent!.trim())).toEqual(['2', 'cups', 'Flour'])
    })

    // Opened for a meal plan, the preview must start from the plan's servings. It used to overwrite
    // them with the recipe's own default once the recipe loaded, so a plan of 10 showed the recipe's 4.
    it('starts from the meal plan servings, not the recipe default, when a meal plan is given', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({ id: 1, servings: 4, steps: [makeStep({ ingredients: [makeIngredient()] })] }))
        apiMock.apiRecipeRelatedList.mockResolvedValue([])

        const wrapper = mountPreview(undefined, { mealPlan: makeMealPlan({ id: 5, servings: 10 }) })
        await flushPromises()

        expect(wrapper.emitted('update:servings')?.at(-1)).toEqual([10])
    })

    // D11 Phase 1: the dialog already auto-unchecks on-hand ingredients silently — make that
    // visible with a pantry jar on the on-hand rows so the pre-uncheck is explained (and still
    // overridable via the row checkbox).
    it('shows a pantry jar on on-hand ingredients and pre-unchecks them', async () => {
        const onHand = makeIngredient({ food: makeFood({ name: 'Flour', foodOnhand: true, inInventory: 'True', earliestExpiry: null }) })
        const needed = makeIngredient({ food: makeFood({ id: 2, name: 'Sugar', foodOnhand: false, inInventory: 'False', earliestExpiry: null }) })
        const recipe = makeRecipe({ id: 1, servings: 4, steps: [makeStep({ ingredients: [onHand, needed] })] })
        apiMock.apiRecipeRetrieve.mockResolvedValue(recipe)
        apiMock.apiRecipeRelatedList.mockResolvedValue([])

        const wrapper = mountPreview()
        await flushPromises()

        // exactly one jar — on the on-hand food (Flour), not the needed one (Sugar)
        expect(document.body.querySelectorAll('.stub-jar').length).toBe(1)

        const entries = (wrapper.vm as any).dialogRecipes[0].entries
        const flour = entries.find((e: any) => e.food?.name === 'Flour')
        const sugar = entries.find((e: any) => e.food?.name === 'Sugar')
        expect(flour.checked).toBe(false)   // on-hand → pre-unchecked
        expect(sugar.checked).toBe(true)    // needed → checked
    })

    // Bug reported live: a recipe with both "lime juice" (on hand) and "lemon juice" (a
    // substitute relationship, not itself on hand) pre-checked lemon juice for shopping - wrong,
    // since a substitute is already available. The pre-check only looked at the food's OWN
    // onhand/ignoreShopping flags, ignoring Food.substituteOnhand (already computed backend-side,
    // reused by #2/#3's substitute-aware availability work elsewhere in the app).
    it('pre-unchecks an ingredient whose substitute is on hand, not itself', async () => {
        const substituteCovered = makeIngredient({ food: makeFood({ name: 'Lemon juice', foodOnhand: false, substituteOnhand: true, inInventory: 'False', earliestExpiry: null, availableSubstitutes: [makeFoodSimple({name: 'Lime juice'})] }) })
        const recipe = makeRecipe({ id: 1, servings: 4, steps: [makeStep({ ingredients: [substituteCovered] })] })
        apiMock.apiRecipeRetrieve.mockResolvedValue(recipe)
        apiMock.apiRecipeRelatedList.mockResolvedValue([])

        const wrapper = mountPreview()
        await flushPromises()

        const entries = (wrapper.vm as any).dialogRecipes[0].entries
        const lemonJuice = entries.find((e: any) => e.food?.name === 'Lemon juice')
        expect(lemonJuice.checked).toBe(false)
    })

    // Follow-up: a substitute-only row should look visibly different from an actually-on-hand
    // row (a distinct swap icon, not the pantry jar) and name the substitute inline - not just in
    // a hover-only tooltip/aria-label - so the user can decide without extra interaction. When
    // several substitutes are available, show specifically the FIRST one (not a random pick like
    // the recipe-view page's IngredientsTable.vue - this is a one-time decision, not a long-lived
    // display, so determinism was chosen over IngredientsTable's session-stable-random spread).
    it('shows a distinct substitute icon and names the first available substitute, not the pantry jar', async () => {
        const substituteCovered = makeIngredient({
            food: makeFood({
                name: 'Lemon juice', foodOnhand: false, substituteOnhand: true, inInventory: 'False', earliestExpiry: null,
                availableSubstitutes: [makeFoodSimple({name: 'Lime juice'}), makeFoodSimple({name: 'Bottled lemon juice'})],
            }),
        })
        const recipe = makeRecipe({ id: 1, servings: 4, steps: [makeStep({ ingredients: [substituteCovered] })] })
        apiMock.apiRecipeRetrieve.mockResolvedValue(recipe)
        apiMock.apiRecipeRelatedList.mockResolvedValue([])

        mountPreview()
        await flushPromises()

        expect(document.body.querySelectorAll('.stub-jar').length).toBe(0)
        expect(document.body.textContent).toContain('Lime juice')
        expect(document.body.textContent).not.toContain('Bottled lemon juice')
    })

    // Staging (loading the recipe, computing ingredients/pantry state) never needed a saved meal
    // plan - only committing does, to link the entries. onBeforeCommit lets the opener (e.g.
    // MealPlanEditor) save an unsaved plan right at that moment instead of forcing it upfront.
    describe('commit with an unsaved meal plan (onBeforeCommit)', () => {
        function setupCommittablePreview(extraProps: Record<string, any> = {}) {
            apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({id: 1, steps: [makeStep({ingredients: [makeIngredient()]})], servings: 4}))
            apiMock.apiRecipeRelatedList.mockResolvedValue([])
            apiMock.apiShoppingListRecipeCreate.mockResolvedValue({id: 99})
            ;(apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mockResolvedValue({})
            return mountPreview(undefined, extraProps)
        }

        it('does not call onBeforeCommit when mealPlan already has an id', async () => {
            const onBeforeCommit = vi.fn()
            const wrapper = setupCommittablePreview({mealPlan: {id: 5}, onBeforeCommit})
            await flushPromises()

            await (wrapper.vm as any).createShoppingListRecipe()
            await flushPromises()

            expect(onBeforeCommit).not.toHaveBeenCalled()
            expect(apiMock.apiShoppingListRecipeCreate).toHaveBeenCalledWith(
                expect.objectContaining({shoppingListRecipe: expect.objectContaining({mealplan: 5})})
            )
        })

        it('calls onBeforeCommit and links entries to the returned id when mealPlan has none yet', async () => {
            const onBeforeCommit = vi.fn().mockResolvedValue({id: 42})
            const wrapper = setupCommittablePreview({onBeforeCommit})
            await flushPromises()

            await (wrapper.vm as any).createShoppingListRecipe()
            await flushPromises()

            expect(onBeforeCommit).toHaveBeenCalled()
            expect(apiMock.apiShoppingListRecipeCreate).toHaveBeenCalledWith(
                expect.objectContaining({shoppingListRecipe: expect.objectContaining({mealplan: 42})})
            )
            expect(wrapper.emitted('created')).toBeTruthy()
        })

        it('aborts without creating anything when onBeforeCommit fails to produce an id', async () => {
            const onBeforeCommit = vi.fn().mockResolvedValue(undefined)
            const wrapper = setupCommittablePreview({onBeforeCommit})
            await flushPromises()

            await (wrapper.vm as any).createShoppingListRecipe()
            await flushPromises()

            expect(onBeforeCommit).toHaveBeenCalled()
            expect(apiMock.apiShoppingListRecipeCreate).not.toHaveBeenCalled()
            expect(wrapper.emitted('created')).toBeFalsy()
        })

        // a host that reviews several recipes at once (the meal plan's bulk shopping) picks the lists once for all of them
        it('takes the shopping lists from the host: no picker of its own, and the entries go to those lists', async () => {
            const wrapper = setupCommittablePreview({hostLists: [{id: 7, name: 'Party'}]})
            await flushPromises()

            expect(wrapper.find('.stub-model-select').exists()).toBe(false)
            await (wrapper.vm as any).createShoppingListRecipe()
            await flushPromises()

            expect((apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate).toHaveBeenCalledWith(
                expect.objectContaining({shoppingListEntryBulkCreate: expect.objectContaining({shoppingListsIds: [7]})})
            )
        })

        // the bulk review merges the rows of several previews into one list and writes ticks back into them
        function mountWith(ingredients: any[], extraProps: Record<string, any>) {
            apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({id: 1, servings: 4, steps: [makeStep({ingredients})]}))
            apiMock.apiRecipeRelatedList.mockResolvedValue([])
            apiMock.apiShoppingListRecipeCreate.mockResolvedValue({id: 99})
            ;(apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mockResolvedValue({})
            return mountPreview(undefined, extraProps)
        }

        it('exposes the rows it would add, scaled to the meal plan servings', async () => {
            const w = mountWith([makeIngredient({amount: 2, food: makeFood({name: 'Flour'})})], {mealPlan: {id: 5, servings: 8}})
            await flushPromises()

            const rows = (w.vm as any).rows
            expect(rows).toHaveLength(1)
            expect(rows[0].amount).toBe(4)
            expect(rows[0].entry.food.name).toBe('Flour')
        })

        // wrapper.vm can read what <script setup> does not expose; a host only gets what is exposed, through its ref
        it('shows a host that holds it by a ref the rows, and a host can tick through them', async () => {
            apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({id: 1, servings: 4, steps: [makeStep({ingredients: [makeIngredient({amount: 1, food: makeFood({name: 'Flour'})})]})]}))
            apiMock.apiRecipeRelatedList.mockResolvedValue([])
            const Host = defineComponent({
                components: {RecipeShoppingPreview},
                setup() { return {recipe: makeRecipe({id: 1, servings: 4}), preview: ref<any>(null)} },
                template: '<recipe-shopping-preview ref="preview" :recipe="recipe" external-commit />',
            })
            const pinia = createPinia(); setActivePinia(pinia)
            const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
            const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
            const host = mount(Host, {attachTo: document.body, global: {plugins: [pinia, i18n, router], stubs: {ModelSelect: true, PantryJarIndicator: true}}})
            mountedWrappers.push(host)
            await flushPromises()

            const rows = (host.vm as any).preview.rows
            expect(rows).toHaveLength(1)
            expect(rows[0].entry.checked).toBe(true)
            rows[0].entry.checked = !rows[0].entry.checked
            await flushPromises()
            expect((host.vm as any).preview.rows[0].entry.checked).toBe(false)
            expect(document.body.querySelector<HTMLInputElement>('[data-test="shopping-row"] input[type="checkbox"]')!.checked).toBe(false)
        })

        it('adds only what is still ticked after a tick was written through an exposed row', async () => {
            const w = mountWith([makeIngredient({amount: 1, food: makeFood({name: 'Flour'})}), makeIngredient({amount: 1, food: makeFood({name: 'Sugar'})})], {mealPlan: {id: 5, servings: 4}})
            await flushPromises()

            ;(w.vm as any).rows[0].entry.checked = false
            await (w.vm as any).createShoppingListRecipe()
            await flushPromises()

            const sent = (apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mock.calls.at(-1)[0].shoppingListEntryBulkCreate.entries
            expect(sent).toHaveLength(1)
        })

        it('keeps its own picker when the host gives no lists', async () => {
            const wrapper = setupCommittablePreview()
            await flushPromises()

            expect(wrapper.find('.stub-model-select').exists()).toBe(true)
        })

        it('says whether the commit worked, so a host adding several can tell what was added', async () => {
            const wrapper = setupCommittablePreview()
            await flushPromises()
            expect(await (wrapper.vm as any).createShoppingListRecipe()).toBe(true)

            apiMock.apiShoppingListRecipeCreate.mockRejectedValue(new Error('boom'))
            expect(await (wrapper.vm as any).createShoppingListRecipe()).toBe(false)
        })
    })

    describe('servings changed in the preview', () => {
        it('rescales the amounts shown and the amounts and servings that are added', async () => {
            apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({id: 1, servings: 4, steps: [makeStep({ingredients: [makeIngredient({amount: 2, food: makeFood({name: 'Flour'})})]})]}))
            apiMock.apiRecipeRelatedList.mockResolvedValue([])
            apiMock.apiShoppingListRecipeCreate.mockResolvedValue({id: 99})
            ;(apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mockResolvedValue({})
            const wrapper = mountPreview()
            await flushPromises()

            await wrapper.find('[data-test="scale-double"]').trigger('click')
            await flushPromises()
            expect(document.body.querySelector('[data-test="shopping-row"] td:nth-child(2)')!.textContent!.trim()).toBe('4')

            await (wrapper.vm as any).createShoppingListRecipe()

            expect(apiMock.apiShoppingListRecipeCreate.mock.calls[0][0].shoppingListRecipe.servings).toBe(8)
            expect((apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mock.calls[0][0].shoppingListEntryBulkCreate.entries.map((e: any) => e.amount)).toEqual([4])
        })
    })

    describe('a recipe saved with 0 servings', () => {
        it('shows and adds finite amounts, counting it as 1 serving', async () => {
            apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({id: 1, servings: 0, steps: [makeStep({ingredients: [makeIngredient({amount: 2, food: makeFood({name: 'Flour'})})]})]}))
            apiMock.apiRecipeRelatedList.mockResolvedValue([])
            apiMock.apiShoppingListRecipeCreate.mockResolvedValue({id: 99})
            ;(apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mockResolvedValue({})
            const wrapper = mountPreview()
            await flushPromises()

            expect(document.body.querySelector('[data-test="shopping-row"] td:nth-child(2)')!.textContent!.trim()).toBe('2')
            await (wrapper.vm as any).createShoppingListRecipe()
            expect((apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mock.calls[0][0].shoppingListEntryBulkCreate.entries.map((e: any) => e.amount)).toEqual([2])
        })
    })

    describe('related recipes that answer out of order', () => {
        const sub = (id: number, name: string) => makeRecipe({id, name, servings: 1, steps: [makeStep({id: id * 10, ingredients: [makeIngredient({id: id * 100, food: makeFood({id: id * 100, name: name + ' food'})})]})]})

        /** the related recipes answer only when the test says, the dish at once */
        async function mountWithPending() {
            const answers: Record<number, {resolve: (r: any) => void, reject: (e: any) => void}> = {}
            const dish = makeRecipe({id: 1, name: 'Dish', servings: 1, steps: [2, 3, 4].map(id => makeStep({id: id + 50, stepRecipe: id, ingredients: []}))})
            apiMock.apiRecipeRetrieve.mockImplementation(({id}: any) => id === 1 ? Promise.resolve(dish)
                : new Promise((resolve, reject) => answers[id] = {resolve, reject}))
            apiMock.apiRecipeRelatedList.mockResolvedValue([{id: 2}, {id: 3}, {id: 4}])
            const wrapper = mountPreview(undefined, {existingEntries: []})
            await flushPromises()
            return {wrapper, answers}
        }

        const panelTitles = () => [...document.body.querySelectorAll('.v-expansion-panel-title')].map(e => e.textContent!.trim())

        it('lists the panels in the order the server relates them', async () => {
            const {answers} = await mountWithPending()

            answers[4].resolve(sub(4, 'Cherry'))
            answers[3].resolve(sub(3, 'Bitters'))
            await flushPromises()
            answers[2].resolve(sub(2, 'Apple'))
            await flushPromises()

            expect(panelTitles()).toEqual(['Dish', 'Apple', 'Bitters', 'Cherry'])
        })

        it('leaves out one that fails to load and keeps the order of the others', async () => {
            const {answers} = await mountWithPending()

            answers[4].resolve(sub(4, 'Cherry'))
            answers[3].reject(new Error('gone'))
            answers[2].resolve(sub(2, 'Apple'))
            await flushPromises()

            expect(panelTitles()).toEqual(['Dish', 'Apple', 'Cherry'])
        })
    })

    describe('quiet', () => {
        it.each([[false, 1], [true, 0]])('with quiet %s says it added %i time(s)', async (quiet, times) => {
            apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({id: 1, servings: 4, steps: [makeStep({ingredients: [makeIngredient()]})]}))
            apiMock.apiRecipeRelatedList.mockResolvedValue([])
            apiMock.apiShoppingListRecipeCreate.mockResolvedValue({id: 99})
            ;(apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mockResolvedValue({})
            const wrapper = mountPreview(undefined, {quiet})
            await flushPromises()
            addPreparedMessage.mockClear()

            expect(await (wrapper.vm as any).createShoppingListRecipe()).toBe(true)

            expect(addPreparedMessage).toHaveBeenCalledTimes(times)
        })
    })

    // the list recipe stayed behind without entries, and the next try added another
    it('removes the list recipe again when its entries cannot be added', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({id: 1, steps: [makeStep({ingredients: [makeIngredient()]})], servings: 4}))
        apiMock.apiRecipeRelatedList.mockResolvedValue([])
        apiMock.apiShoppingListRecipeCreate.mockResolvedValue({id: 99})
        ;(apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mockRejectedValue(new Error('boom'))
        apiMock.apiShoppingListRecipeDestroy.mockResolvedValue(undefined)
        const wrapper = mountPreview()
        await flushPromises()

        expect(await (wrapper.vm as any).createShoppingListRecipe()).toBe(false)

        expect(apiMock.apiShoppingListRecipeDestroy).toHaveBeenCalledWith({id: 99})
    })

    // it is an add beside the editor's own Save, so it is not a second main button: tonal, with the cart
    it('draws Add to Shopping as a tonal button with the shopping icon', async () => {
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({id: 1, steps: [makeStep({ingredients: [makeIngredient()]})], servings: 4}))
        apiMock.apiRecipeRelatedList.mockResolvedValue([])
        const wrapper = mountPreview()
        await flushPromises()
        const add = wrapper.findAllComponents({name: 'VBtn'}).find(b => b.text().includes('Add_to_Shopping'))!
        expect(add.props('variant')).toBe('tonal')
        expect(add.props('prependIcon')).toBe('$shopping')
        wrapper.unmount()
    })

    // Once entries already exist for this recipe+meal plan, the same component switches to
    // live mode: checkboxes reflect the real ShoppingListEntry rows and toggling one immediately
    // creates/deletes it via the API - there's no separate "commit" step to review/undo.
    describe('live mode (existingEntries provided)', () => {
        function setupLivePreview(existingEntries: any[], extraProps: Record<string, any> = {}) {
            apiMock.apiRecipeRetrieve.mockResolvedValue(makeRecipe({
                id: 1, servings: 4,
                steps: [makeStep({ingredients: [makeIngredient({id: 11, food: makeFood({name: 'Flour'})})]})],
            }))
            apiMock.apiRecipeRelatedList.mockResolvedValue([])
            return mountPreview(undefined, {existingEntries, mealPlan: {id: 7}, ...extraProps})
        }

        it('hides the commit button and shopping-list picker', async () => {
            setupLivePreview([])
            await flushPromises()

            expect(document.body.querySelector('.stub-model-select')).toBeNull()
            expect(document.body.textContent).not.toContain('Add_to_Shopping')
        })

        it('pre-checks a row that already has a matching entry, by ingredient id', async () => {
            const wrapper = setupLivePreview([makeShoppingListEntry({id: 501, ingredient: 11})])
            await flushPromises()

            const entries = (wrapper.vm as any).dialogRecipes[0].entries
            expect(entries[0].checked).toBe(true)
            expect(entries[0].entryId).toBe(501)
        })

        it('leaves a row unchecked when no matching entry exists', async () => {
            const wrapper = setupLivePreview([])
            await flushPromises()

            const entries = (wrapper.vm as any).dialogRecipes[0].entries
            expect(entries[0].checked).toBe(false)
            expect(entries[0].entryId).toBeUndefined()
        })

        it('checking an unchecked row creates a shopping list entry linked to the meal plan', async () => {
            ;(apiMock as any).apiShoppingListEntryCreate.mockResolvedValue(makeShoppingListEntry({id: 900, ingredient: 11}))
            const wrapper = setupLivePreview([])
            await flushPromises()

            await (wrapper.vm as any).toggleEntry((wrapper.vm as any).dialogRecipes[0].entries[0])
            await flushPromises()

            expect(apiMock.apiShoppingListEntryCreate).toHaveBeenCalledWith(
                expect.objectContaining({shoppingListEntry: expect.objectContaining({mealplanId: 7, ingredient: 11})})
            )
            expect((wrapper.vm as any).dialogRecipes[0].entries[0].checked).toBe(true)
            expect((wrapper.vm as any).dialogRecipes[0].entries[0].entryId).toBe(900)
        })

        it('unchecking a checked row deletes the linked shopping list entry', async () => {
            ;(apiMock as any).apiShoppingListEntryDestroy.mockResolvedValue(undefined)
            const wrapper = setupLivePreview([makeShoppingListEntry({id: 501, ingredient: 11})])
            await flushPromises()

            await (wrapper.vm as any).toggleEntry((wrapper.vm as any).dialogRecipes[0].entries[0])
            await flushPromises()

            expect(apiMock.apiShoppingListEntryDestroy).toHaveBeenCalledWith(expect.objectContaining({id: 501}))
            expect((wrapper.vm as any).dialogRecipes[0].entries[0].checked).toBe(false)
            expect((wrapper.vm as any).dialogRecipes[0].entries[0].entryId).toBeUndefined()
        })

        it('a rapid double-tap while the create is still in flight does not fire a broken delete (re-entrancy guard)', async () => {
            let resolveCreate: (v: any) => void
            ;(apiMock as any).apiShoppingListEntryCreate.mockReturnValue(new Promise(r => { resolveCreate = r }))
            const wrapper = setupLivePreview([])
            await flushPromises()

            const entry = (wrapper.vm as any).dialogRecipes[0].entries[0]
            // Tap 1: unchecked -> checked; the create call is in flight, entryId still unset.
            ;(wrapper.vm as any).toggleEntry(entry)
            await flushPromises()
            expect(entry.checked).toBe(true)
            expect(entry.entryId).toBeUndefined()

            // Tap 2: immediately, before the create resolves. Without a guard this builds a
            // delete payload with id: undefined (entryId still unset) and fires it.
            ;(wrapper.vm as any).toggleEntry(entry)
            await flushPromises()
            expect(apiMock.apiShoppingListEntryDestroy).not.toHaveBeenCalled()

            resolveCreate!(makeShoppingListEntry({id: 900, ingredient: 11}))
            await flushPromises()
            expect(entry.entryId).toBe(900)
        })
    })

    // A food made from a recipe (Bitters) is either bought or made: Make Yes puts the sub-recipe's ingredients on the list
    // in place of the food's own line, No keeps the food line. Never both. A recipe embedded in a step is always included.
    describe('make or buy for a food that is a recipe', () => {
        function setupMakePreview(extraProps: Record<string, any> = {}) {
            const bitters = makeRecipe({id: 2, name: 'Bitters', servings: 1, steps: [makeStep({id: 20, ingredients: [makeIngredient({id: 21, amount: 4, food: makeFood({id: 21, name: 'Sugar'})})]})]})
            const cream = makeRecipe({id: 3, name: 'Cream', servings: 1, steps: [makeStep({id: 30, ingredients: [makeIngredient({id: 31, amount: 2, food: makeFood({id: 31, name: 'Milk'})})]})]})
            const dish = makeRecipe({
                id: 1, servings: 4,
                steps: [makeStep({id: 10, ingredients: [
                    makeIngredient({id: 11, amount: 8, food: makeFood({id: 11, name: 'Lime'})}),
                    makeIngredient({id: 12, amount: 1, food: makeFood({id: 12, name: 'Bitters', recipe: {id: 2, name: 'Bitters', url: ''}})}),
                ]}), makeStep({id: 13, stepRecipe: 3, stepRecipeScale: 1, ingredients: []})],
            })
            apiMock.apiRecipeRetrieve.mockImplementation(({id}: any) => Promise.resolve({1: dish, 2: bitters, 3: cream}[id as 1 | 2 | 3]))
            // only the dish's own id has related recipes, so asking about another one shows none
            apiMock.apiRecipeRelatedList.mockImplementation(({id}: any) => Promise.resolve(id === 1 ? [{id: 2}, {id: 3}] : []))
            apiMock.apiShoppingListRecipeCreate.mockResolvedValue({id: 99})
            ;(apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mockResolvedValue({})
            return mountPreview(undefined, {mealPlan: {id: 5, servings: 4}, ...extraProps})
        }

        // the meal plan dialog's Prep section has already loaded the dish and its sub-recipes: opening the Shopping tab must not fetch them again
        it('uses recipes that were already loaded instead of fetching them again', async () => {
            const bitters = makeRecipe({id: 2, name: 'Bitters', servings: 1, steps: [makeStep({id: 20, ingredients: [makeIngredient({id: 21, amount: 4, food: makeFood({id: 21, name: 'Sugar'})})]})]})
            const dish = makeRecipe({id: 1, servings: 4, steps: [makeStep({id: 10, ingredients: [makeIngredient({id: 12, amount: 1, food: makeFood({id: 12, name: 'Bitters', recipe: {id: 2, name: 'Bitters', url: ''}})})]})]})
            const wrapper = mountPreview(undefined, {mealPlan: {id: 5, servings: 4}, madeRecipeIds: [], preloaded: {dish, related: [bitters]}})
            await flushPromises()

            expect(apiMock.apiRecipeRetrieve).not.toHaveBeenCalled()
            expect(apiMock.apiRecipeRelatedList).not.toHaveBeenCalled()
            expect(document.body.querySelector('[data-test="prep-button"]')).not.toBeNull()  // and it still shows the sub-recipe
            expect([...document.body.querySelectorAll('[data-test="shopping-row"]')].map(tr => tr.textContent)).toEqual([expect.stringContaining('Bitters')])
            expect(wrapper.exists()).toBe(true)
        })

        it('does not show its own help inside the meal plan dialog, where the Prep section has it', async () => {
            setupMakePreview({madeRecipeIds: []})
            await flushPromises()

            expect(document.body.querySelector('[data-test="prep-help"]')).toBeNull()
        })

        async function committedFoodIds(wrapper: ReturnType<typeof mount>): Promise<number[]> {
            await (wrapper.vm as any).createShoppingListRecipe()
            await flushPromises()
            return (apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mock.calls[0][0].shoppingListEntryBulkCreate.entries.map((e: any) => e.foodId).sort()
        }

        it('buys the food by default: its own line, none of the sub-recipe\'s ingredients', async () => {
            const wrapper = setupMakePreview()
            await flushPromises()

            expect(await committedFoodIds(wrapper)).toEqual([11, 12])
        })

        it('makes it on Yes: the sub-recipe\'s ingredients, not the food\'s own line', async () => {
            const wrapper = setupMakePreview()
            await flushPromises()

            ;(wrapper.vm as any).setMake(2, true)

            expect(await committedFoodIds(wrapper)).toEqual([11, 21])
        })

        it('adds an embedded recipe\'s ingredients on Yes, and nothing for it on No (it has no food line)', async () => {
            const wrapper = setupMakePreview()
            await flushPromises()
            expect(await committedFoodIds(wrapper)).toEqual([11, 12])

            apiMock.apiShoppingListRecipeCreate.mockClear()
            ;(apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mockClear()
            ;(wrapper.vm as any).setMake(3, true)

            expect(await committedFoodIds(wrapper)).toEqual([11, 12, 31])
        })

        it('goes back to buying on No, with nothing left over from the Yes', async () => {
            const wrapper = setupMakePreview()
            await flushPromises()

            ;(wrapper.vm as any).setMake(2, true)
            ;(wrapper.vm as any).setMake(2, false)

            expect(await committedFoodIds(wrapper)).toEqual([11, 12])
        })

        it('keeps a row\'s ticked state when toggled away and back', async () => {
            const wrapper = setupMakePreview()
            await flushPromises()
            ;(wrapper.vm as any).setMake(2, true)
            const sugar = (wrapper.vm as any).dialogRecipes.find((r: any) => r.recipe.id === 2).entries[0]
            sugar.checked = false

            ;(wrapper.vm as any).setMake(2, false)
            ;(wrapper.vm as any).setMake(2, true)

            expect(await committedFoodIds(wrapper)).toEqual([11])
        })

        // One control on the row itself: a Prep button on a food that is a recipe, and a row of its own (name and the same button) for a
        // recipe a step embeds. Pressing Prep turns the row into the recipe's ingredients, in place; the button then says Shop or Skip.
        describe('the Prep button on the rows', () => {
            const rowOf = (selector: string) => document.body.querySelector(selector) as HTMLElement | null
            const buttonIn = (el: HTMLElement | null) => el?.querySelector('[data-test="prep-button"]') as HTMLElement | null

            it('puts a Prep button on the food line of a food that is a recipe, and on no other food', async () => {
                setupMakePreview()
                await flushPromises()

                expect(buttonIn(rowOf('[data-test="shopping-row"][data-food-id="12"]'))?.textContent?.trim()).toBe('Prep')
                expect(buttonIn(rowOf('[data-test="shopping-row"][data-food-id="11"]'))).toBeNull()
            })

            it('gives a recipe a step embeds a row of its own, with the same button', async () => {
                setupMakePreview()
                await flushPromises()

                const row = rowOf('[data-test="prep-row"][data-recipe-id="3"]')
                expect(row?.textContent).toContain('Cream')
                expect(buttonIn(row)?.textContent?.trim()).toBe('Prep')
            })

            // so it cannot be mistaken for an ingredient: it says which step it comes from, and every recipe row carries the recipe icon
            it('names the step a step-embedded recipe comes from', async () => {
                setupMakePreview()
                await flushPromises()

                expect(rowOf('[data-test="prep-row"][data-recipe-id="3"]')?.textContent).toContain('Step 2: Cream')  // the dish\'s second step embeds it
            })

            it('does not name a step for a food that became a recipe', async () => {
                setupMakePreview({madeRecipeIds: [2], lockedRecipeIds: [], prepServings: {2: 1}})
                await flushPromises()

                expect(rowOf('[data-test="prep-row"][data-recipe-id="2"]')?.textContent).not.toContain('Step')
            })

            it('turns a food\'s line into the recipe\'s ingredients in place when Prep is pressed, and the button says Shop', async () => {
                setupMakePreview()
                await flushPromises()

                buttonIn(rowOf('[data-test="shopping-row"][data-food-id="12"]'))!.click()
                await flushPromises()

                expect(rowOf('[data-test="shopping-row"][data-food-id="12"]')).toBeNull()
                const header = rowOf('[data-test="prep-row"][data-recipe-id="2"]')
                expect(buttonIn(header)?.textContent?.trim()).toBe('Shop')
                expect(document.body.querySelectorAll('[data-test="prep-ingredient"][data-recipe-id="2"]')).toHaveLength(1)  // Sugar
            })

            it('shows an embedded recipe\'s ingredients when Prep is pressed, and the button says Skip', async () => {
                setupMakePreview()
                await flushPromises()
                expect(document.body.querySelectorAll('[data-test="prep-ingredient"][data-recipe-id="3"]')).toHaveLength(0)

                buttonIn(rowOf('[data-test="prep-row"][data-recipe-id="3"]'))!.click()
                await flushPromises()

                expect(buttonIn(rowOf('[data-test="prep-row"][data-recipe-id="3"]'))?.textContent?.trim()).toBe('Skip')
                expect(document.body.querySelectorAll('[data-test="prep-ingredient"][data-recipe-id="3"]')).toHaveLength(1)  // Milk
            })

            it('puts the food line back when Shop is pressed', async () => {
                setupMakePreview()
                await flushPromises()
                buttonIn(rowOf('[data-test="shopping-row"][data-food-id="12"]'))!.click()
                await flushPromises()

                buttonIn(rowOf('[data-test="prep-row"][data-recipe-id="2"]'))!.click()
                await flushPromises()

                expect(rowOf('[data-test="shopping-row"][data-food-id="12"]')).not.toBeNull()
                expect(document.body.querySelectorAll('[data-test="prep-ingredient"][data-recipe-id="2"]')).toHaveLength(0)
            })

            it('has a help button when there is something to prep', async () => {
                setupMakePreview()
                await flushPromises()

                expect(document.body.querySelector('[data-test="prep-help"]')).not.toBeNull()
            })

            it('leaves the help button out for a host that explains the review once', async () => {
                setupMakePreview({hideHelp: true})
                await flushPromises()

                // there is something to prep, so only the host's word keeps the button away
                expect(document.body.querySelector('[data-test="prep-row"]')).not.toBeNull()
                expect(document.body.querySelector('[data-test="prep-help"]')).toBeNull()
            })

            it('from the meal plan, hands the press up instead of keeping the answer', async () => {
                const wrapper = setupMakePreview({madeRecipeIds: [], lockedRecipeIds: [], prepServings: {}})
                await flushPromises()

                buttonIn(rowOf('[data-test="shopping-row"][data-food-id="12"]'))!.click()

                expect(wrapper.emitted('make')).toEqual([[2, true]])
            })

            it('shows an already planned recipe as on, with the button unable to change it', async () => {
                setupMakePreview({madeRecipeIds: [2], lockedRecipeIds: [2], prepServings: {}})
                await flushPromises()

                const header = rowOf('[data-test="prep-row"][data-recipe-id="2"]')
                expect(buttonIn(header)?.getAttribute('disabled')).not.toBeNull()
                expect(header?.textContent).toContain('AlreadyPlanned')
                expect(document.body.querySelectorAll('[data-test="prep-ingredient"][data-recipe-id="2"]')).toHaveLength(0)
            })
        })

        // Opened from the meal plan the same question is asked, but the Prep section owns the answer (it plans the making): the
        // Shopping tab shows and changes that one answer, and a Yes lists the sub-recipe's ingredients to tick, which go on the
        // prep entry's own list.
        describe('opened from the meal plan, where the Prep section owns the answer', () => {
            const prepEntry = {id: 77, recipe: {id: 2}}

            function mountFromPlan(extra: Record<string, any> = {}) {
                return setupMakePreview({madeRecipeIds: [], lockedRecipeIds: [], prepServings: {}, prepEntryFor: () => prepEntry, ...extra})
            }

            function bulkCalls() {
                return (apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mock.calls.map((c: any) => ({id: c[0].id, entries: c[0].shoppingListEntryBulkCreate.entries}))
            }

            it('asks the question here too', async () => {
                mountFromPlan()
                await flushPromises()

                const prepText = (selector: string) => document.body.querySelector(`${selector} [data-test="prep-button"]`)?.textContent?.trim()
                expect(prepText('[data-test="shopping-row"][data-food-id="12"]')).toBe('Prep')
                expect(prepText('[data-test="prep-row"][data-recipe-id="3"]')).toBe('Prep')
            })

            it('hands the answer to the Prep section instead of keeping its own', async () => {
                const wrapper = mountFromPlan()
                await flushPromises()

                ;(wrapper.vm as any).setMake(2, true)

                expect(wrapper.emitted('make')).toEqual([[2, true]])
                expect((wrapper.vm as any).isMade(2)).toBe(false)  // only the Prep section's answer counts, and it has not changed it yet
            })

            it('shows what the Prep section says: made', async () => {
                const wrapper = mountFromPlan({madeRecipeIds: [2], prepServings: {2: 3}})
                await flushPromises()

                expect((wrapper.vm as any).isMade(2)).toBe(true)
            })

            it('buys the food when it is not being made: its own line, nothing for the prep entry', async () => {
                const wrapper = mountFromPlan()
                await flushPromises()

                expect(await committedFoodIds(wrapper)).toEqual([11, 12])
                expect(bulkCalls()).toHaveLength(1)
            })

            it('lists the sub-recipe\'s ingredients to tick when it is made, scaled to the prep entry\'s servings', async () => {
                const wrapper = mountFromPlan({madeRecipeIds: [2], prepServings: {2: 3}})
                await flushPromises()

                const section = (wrapper.vm as any).visibleRecipes.find((r: any) => r.recipe.id === 2)
                expect(section).toBeDefined()
                expect(section.entries.map((e: any) => e.food.id)).toEqual([21])
                // Sugar 4 for one serving of the recipe, so 12 for the 3 servings of the prep entry
                expect(section.entries[0].amount * (wrapper.vm as any).entryFactor(section.entries[0])).toBe(12)
            })

            it('puts those ingredients on the prep entry\'s own list, not the dish\'s', async () => {
                const wrapper = mountFromPlan({madeRecipeIds: [2], prepServings: {2: 3}})
                await flushPromises()
                ;(apiMock as any).apiShoppingListRecipeCreate.mockReset()
                apiMock.apiShoppingListRecipeCreate.mockResolvedValueOnce({id: 99}).mockResolvedValueOnce({id: 100})

                await (wrapper.vm as any).createShoppingListRecipe()
                await flushPromises()

                const creates = apiMock.apiShoppingListRecipeCreate.mock.calls.map((c: any) => c[0].shoppingListRecipe)
                expect(creates).toEqual([
                    expect.objectContaining({recipe: 1, mealplan: 5}),
                    {recipe: 2, servings: 3, mealplan: 77},
                ])
                const [dish, prep] = bulkCalls()
                expect(dish).toMatchObject({id: 99})
                expect(dish.entries.map((e: any) => e.foodId).sort()).toEqual([11])  // not the food's own line, not the syrup's ingredients
                expect(prep).toMatchObject({id: 100})
                expect(prep.entries).toEqual([expect.objectContaining({foodId: 21, amount: 12})])
            })

            it('makes an embedded recipe the same way: its own prep entry, its own list, scaled to the prep entry', async () => {
                const wrapper = mountFromPlan({madeRecipeIds: [3], prepServings: {3: 2}, prepEntryFor: (id: number) => ({id: 78, recipe: {id}})})
                await flushPromises()
                apiMock.apiShoppingListRecipeCreate.mockReset()
                apiMock.apiShoppingListRecipeCreate.mockResolvedValueOnce({id: 99}).mockResolvedValueOnce({id: 100})

                await (wrapper.vm as any).createShoppingListRecipe()
                await flushPromises()

                const creates = apiMock.apiShoppingListRecipeCreate.mock.calls.map((c: any) => c[0].shoppingListRecipe)
                expect(creates[1]).toEqual({recipe: 3, servings: 2, mealplan: 78})
                const [dish, prep] = bulkCalls()
                expect(dish.entries.map((e: any) => e.foodId).sort()).toEqual([11, 12])
                expect(prep.entries).toEqual([expect.objectContaining({foodId: 31, amount: 4})])  // Milk 2 for one serving of the recipe, 4 for the prep entry's 2
            })

            it('leaves an unticked ingredient off the prep entry\'s list', async () => {
                const wrapper = mountFromPlan({madeRecipeIds: [2], prepServings: {2: 3}})
                await flushPromises()
                ;(wrapper.vm as any).visibleRecipes.find((r: any) => r.recipe.id === 2).entries[0].checked = false
                apiMock.apiShoppingListRecipeCreate.mockReset()
                apiMock.apiShoppingListRecipeCreate.mockResolvedValue({id: 99})

                await (wrapper.vm as any).createShoppingListRecipe()
                await flushPromises()

                expect(apiMock.apiShoppingListRecipeCreate).toHaveBeenCalledTimes(1)  // nothing ticked, so no list for the prep entry
            })

            it('asks the opener to create the prep entries first, even when the plan already exists', async () => {
                const onBeforeCommit = vi.fn().mockResolvedValue({id: 5})
                const prepEntryFor = vi.fn(() => prepEntry)
                const wrapper = mountFromPlan({madeRecipeIds: [2], prepServings: {2: 3}, onBeforeCommit, prepEntryFor})
                await flushPromises()

                await (wrapper.vm as any).createShoppingListRecipe()
                await flushPromises()

                expect(onBeforeCommit).toHaveBeenCalledTimes(1)
                expect(onBeforeCommit.mock.invocationCallOrder[0]).toBeLessThan(prepEntryFor.mock.invocationCallOrder[0])
            })

            it('takes back both lists when the prep entry\'s ingredients cannot be added, also if removing the first fails', async () => {
                const wrapper = mountFromPlan({madeRecipeIds: [2], prepServings: {2: 3}})
                await flushPromises()
                const failure = new Error('boom')
                const removeFailure = new Error('gone')
                apiMock.apiShoppingListRecipeCreate.mockReset().mockResolvedValueOnce({id: 99}).mockResolvedValueOnce({id: 100})
                ;(apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mockReset().mockResolvedValueOnce({}).mockRejectedValueOnce(failure)
                apiMock.apiShoppingListRecipeDestroy.mockReset().mockRejectedValueOnce(removeFailure).mockResolvedValue(undefined)
                addError.mockClear()

                expect(await (wrapper.vm as any).createShoppingListRecipe()).toBe(false)

                expect(apiMock.apiShoppingListRecipeDestroy.mock.calls).toEqual([[{id: 99}], [{id: 100}]])
                expect(addError.mock.calls).toEqual([['CREATE_ERROR', failure], ['DELETE_ERROR', removeFailure]])
                expect(wrapper.emitted('created')).toBeUndefined()
            })

            it('adds nothing for a sub-recipe whose prep entry could not be found', async () => {
                const wrapper = mountFromPlan({madeRecipeIds: [2], prepServings: {2: 3}, prepEntryFor: () => undefined})
                await flushPromises()
                apiMock.apiShoppingListRecipeCreate.mockReset()
                apiMock.apiShoppingListRecipeCreate.mockResolvedValue({id: 99})

                await (wrapper.vm as any).createShoppingListRecipe()
                await flushPromises()

                expect(apiMock.apiShoppingListRecipeCreate).toHaveBeenCalledTimes(1)
            })

            it('shows an already planned sub-recipe as made, with no ingredients to tick and no way to switch it off', async () => {
                const wrapper = mountFromPlan({madeRecipeIds: [2], lockedRecipeIds: [2]})
                await flushPromises()

                expect((wrapper.vm as any).isMade(2)).toBe(true)
                expect((wrapper.vm as any).isLocked(2)).toBe(true)
                expect((wrapper.vm as any).visibleRecipes.find((r: any) => r.recipe.id === 2)).toBeUndefined()
                expect(await committedFoodIds(wrapper)).toEqual([11])  // its own list was made when it was planned
            })

            it('keeps a made food\'s own line off the dish\'s list', async () => {
                const wrapper = mountFromPlan({madeRecipeIds: [2], prepServings: {2: 1}})
                await flushPromises()

                expect(await committedFoodIds(wrapper)).toEqual([11])
            })
        })
    })

    // A step that embeds a recipe at a scale (step_recipe_scale) uses that fraction of it: half the sub-recipe's
    // amounts on the list, not all of them. The server applies it too, so the preview has to agree with it.
    describe('a recipe embedded in a step at a scale', () => {
        function setupScaledPreview(extraProps: Record<string, any> = {}) {
            const sub = makeRecipe({id: 2, servings: 1, steps: [makeStep({id: 20, ingredients: [makeIngredient({id: 21, amount: 4, food: makeFood({id: 21, name: 'Sugar'})})]})]})
            const parent = makeRecipe({
                id: 1, servings: 4,
                steps: [makeStep({id: 10, ingredients: [makeIngredient({id: 11, amount: 8, food: makeFood({id: 11, name: 'Lime'})})]}),
                    makeStep({id: 12, stepRecipe: 2, stepRecipeScale: 0.5, ingredients: []})],
            })
            apiMock.apiRecipeRetrieve.mockImplementation(({id}: any) => Promise.resolve(id === 2 ? sub : parent))
            apiMock.apiRecipeRelatedList.mockResolvedValue([{id: 2}])
            apiMock.apiShoppingListRecipeCreate.mockResolvedValue({id: 99})
            ;(apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mockResolvedValue({})
            return mountPreview(undefined, {mealPlan: {id: 5, servings: 4}, ...extraProps})
        }

        it('commits half of the embedded recipe, and all of the recipe\'s own ingredients', async () => {
            const wrapper = setupScaledPreview()
            await flushPromises()
            ;(wrapper.vm as any).setMake(2, true)

            await (wrapper.vm as any).createShoppingListRecipe()
            await flushPromises()

            const sent = (apiMock as any).apiShoppingListRecipeBulkCreateEntriesCreate.mock.calls[0][0].shoppingListEntryBulkCreate.entries
            expect(sent.find((e: any) => e.foodId === 21).amount).toBe(2)
            expect(sent.find((e: any) => e.foodId === 11).amount).toBe(8)
        })

        it('scales the entry it creates in live mode by the step as well', async () => {
            ;(apiMock as any).apiShoppingListEntryCreate.mockResolvedValue(makeShoppingListEntry({id: 900, ingredient: 21}))
            const wrapper = setupScaledPreview({existingEntries: []})
            await flushPromises()

            const sugar = (wrapper.vm as any).dialogRecipes.find((r: any) => r.recipe.id === 2).entries[0]
            ;(wrapper.vm as any).toggleEntry(sugar)
            await flushPromises()

            expect((apiMock as any).apiShoppingListEntryCreate.mock.calls[0][0].shoppingListEntry.amount).toBe(2)
        })
    })
})

describe('RecipeShoppingPreview when the recipe cannot be read', () => {
    const mountIt = async () => {
        const pinia = createPinia()
        pinia.use(({store}) => { if (store.$id === 'user_preference_store') store.userSettings = makeUserPreference() as any })
        setActivePinia(pinia)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const wrapper = mount(RecipeShoppingPreview, {
            props: {recipe: makeRecipe({id: 1}), externalCommit: true},
            global: {plugins: [pinia, i18n], stubs: {ModelSelect: true}},
        })
        await flushPromises()
        return wrapper
    }

    beforeEach(() => {
        resetApiMock()
        addError.mockClear()
        apiMock.apiRecipeRetrieve = vi.fn().mockResolvedValue(makeRecipe({id: 1, servings: 4, steps: [makeStep({ingredients: [makeIngredient()]})]}))
        apiMock.apiRecipeRelatedList = vi.fn().mockResolvedValue([])
        apiMock.apiShoppingListRecipeCreate = vi.fn().mockResolvedValue({id: 1})
    })

    it.each(['apiRecipeRetrieve', 'apiRecipeRelatedList'] as const)('stops loading, says so and adds nothing when %s fails, and Retry reads it again', async method => {
        const failure = new Error('offline')
        const answer = apiMock[method]
        apiMock[method] = vi.fn().mockRejectedValue(failure)

        const wrapper = await mountIt()

        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
        expect(wrapper.find('.state-block--error').exists()).toBe(true)
        expect(wrapper.find('.state-block--loading').exists()).toBe(false)
        expect((wrapper.vm as any).failed).toBe(true)
        expect(await (wrapper.vm as any).createShoppingListRecipe()).toBe(false)
        expect(apiMock.apiShoppingListRecipeCreate).not.toHaveBeenCalled()

        apiMock[method] = answer
        await wrapper.get('[data-test="error-state-retry"]').trigger('click')
        await flushPromises()

        expect(wrapper.find('.state-block--error').exists()).toBe(false)
        expect(wrapper.findAll('[data-test="shopping-row"]')).toHaveLength(1)
        expect((wrapper.vm as any).failed).toBe(false)
    })
})

describe('RecipeShoppingPreview, a write that fails', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    beforeEach(() => {
        resetApiMock()
        addError.mockClear()
        apiMock.apiRecipeRetrieve = vi.fn().mockResolvedValue(makeRecipe({id: 1, servings: 4, steps: [makeStep({ingredients: [makeIngredient({id: 11, food: makeFood({name: 'Flour'})})]})]}))
        apiMock.apiRecipeRelatedList = vi.fn().mockResolvedValue([])
        apiMock.apiShoppingListRecipeCreate = vi.fn()
    })
    afterEach(() => wrapper?.unmount())

    async function mounted(extraProps: Record<string, any>) {
        const pinia = createPinia()
        pinia.use(({store}) => {
            if (store.$id === 'user_preference_store') store.userSettings = makeUserPreference() as any
        })
        setActivePinia(pinia)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
        wrapper = mount(RecipeShoppingPreview, {
            props: {recipe: makeRecipe({id: 1, servings: 4}), ...extraProps},
            global: {plugins: [pinia, i18n, router], stubs: {ModelSelect: true, PantryJarIndicator: true}},
        })
        await flushPromises()
        const vm = wrapper.vm as any
        return {vm, entry: () => vm.dialogRecipes[0].entries[0]}
    }

    it('takes the tick back when the entry could not be created', async () => {
        ;(apiMock as any).apiShoppingListEntryCreate = vi.fn().mockRejectedValue(new Error('offline'))
        const {vm, entry} = await mounted({existingEntries: [], mealPlan: {id: 7}})

        vm.toggleEntry(entry())
        await flushPromises()

        expect(entry().checked).toBe(false)
    })

    it('ticks the row again when its entry could not be deleted', async () => {
        ;(apiMock as any).apiShoppingListEntryDestroy = vi.fn().mockRejectedValue(new Error('offline'))
        const {vm, entry} = await mounted({existingEntries: [makeShoppingListEntry({id: 501, ingredient: 11})], mealPlan: {id: 7}})

        vm.toggleEntry(entry())
        await flushPromises()

        expect([entry().checked, entry().entryId]).toEqual([true, 501])
    })

    it('leaves the row unticked when its entry is already gone', async () => {
        ;(apiMock as any).apiShoppingListEntryDestroy = vi.fn().mockRejectedValue(new ResponseError({status: 404} as any))
        const {vm, entry} = await mounted({existingEntries: [makeShoppingListEntry({id: 501, ingredient: 11})], mealPlan: {id: 7}})

        vm.toggleEntry(entry())
        await flushPromises()

        expect([entry().checked, entry().entryId]).toEqual([false, undefined])
    })

    it('is usable again when the opener fails to save the meal plan', async () => {
        const {vm} = await mounted({onBeforeCommit: vi.fn().mockRejectedValue(new Error('offline'))})

        await expect(vm.createShoppingListRecipe()).resolves.toBe(false)

        expect(wrapper!.emitted('update:loading')?.at(-1) ?? [vm.loading]).toEqual([false])
        expect(apiMock.apiShoppingListRecipeCreate).not.toHaveBeenCalled()
    })
})
