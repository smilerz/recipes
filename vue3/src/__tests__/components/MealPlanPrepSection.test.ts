import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {DateTime} from 'luxon'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeFood, makeIngredient, makeMealPlan, makeMealType, makeRecipe, makeRecipeOverview, makeStep} from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addPreparedMessage: vi.fn(), addMessage: vi.fn(), messages: [], snackbarQueue: []}),
}))

import MealPlanPrepSection from '@/components/display/MealPlanPrepSection.vue'

const DISH_DATE = new Date(2026, 10, 26, 12, 0)  // Thu 11/26, the day of the Daiquiri
const mealType = makeMealType({id: 3, name: 'Drinks'})

describe('MealPlanPrepSection', () => {
    let wrappers: ReturnType<typeof mount>[] = []

    // "today" is pinned before the dates the tests use: the plans that count run from today up to the dish's day, and the real date
    // is long past these (only the date is faked, so timers and promises behave as usual)
    beforeEach(() => {
        vi.useFakeTimers({toFake: ['Date'], now: new Date(2026, 10, 20, 9, 0)})
        resetApiMock()
        apiMock.apiRecipeRetrieve = vi.fn()
        apiMock.apiRecipeRelatedList = vi.fn()
        apiMock.apiMealPlanList = vi.fn().mockResolvedValue({results: []})
        apiMock.apiMealPlanCreate = vi.fn().mockImplementation(({mealPlan}: any) => Promise.resolve({...mealPlan, id: 900}))
        apiMock.apiMealPlanPartialUpdate = vi.fn().mockImplementation(({id, patchedMealPlan}: any) => Promise.resolve({id, ...patchedMealPlan}))
        wrappers = []
    })

    afterEach(() => {
        wrappers.forEach(w => w.unmount())
        vi.useRealTimers()
    })

    /** a Daiquiri (recipe servings 1, planned for 2) whose food "Simple syrup" is a recipe of 4 servings */
    async function mountPrep({related = [makeRecipe({id: 2, name: 'Simple syrup', servings: 4})], dishSteps = [] as any[], props = {}, pinia = createPinia()} = {}) {
        apiMock.apiRecipeRetrieve.mockImplementation(({id}: any) =>
            Promise.resolve(id === 1 ? makeRecipe({id: 1, name: 'Daiquiri', servings: 1, steps: dishSteps}) : related.find(r => r.id === id)))
        apiMock.apiRecipeRelatedList.mockResolvedValue(related.map(r => ({id: r.id, name: r.name})))
        setActivePinia(pinia)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {StepRecipeRow: 'Step {n}: {name}', ExistingPlans: 'Existing plans', CreateNewPlan: 'Create new plan', NewPlan: 'New plan', ServingsCount: '{n} serving | {n} servings'}}, missingWarn: false, fallbackWarn: false})
        const wrapper = mount(MealPlanPrepSection, {
            attachTo: document.body,
            props: {recipe: makeRecipeOverview({id: 1, name: 'Daiquiri'}), servings: 2, fromDate: DISH_DATE, mealType, dishName: 'Daiquiri', ...props},
            global: {plugins: [pinia, i18n], stubs: {ModelEditDialog: {name: 'ModelEditDialog', props: ['model', 'itemId', 'modelValue'], emits: ['update:modelValue'], template: '<div/>'}}},
        })
        wrappers.push(wrapper)
        await flushPromises()
        return wrapper
    }

    // 2 dish servings x 4 syrup servings = 8; the entry follows the dish until someone sets it by hand
    it('scales a pending prep entry when the dish servings change', async () => {
        const wrapper = await mountPrep()
        ;(wrapper.vm as any).setMake(2, true)
        expect((wrapper.vm as any).pendingServings[2]).toBe(8)

        await wrapper.setProps({servings: 4})

        expect((wrapper.vm as any).pendingServings[2]).toBe(16)
    })

    it('leaves a prep entry alone once its servings were set by hand', async () => {
        const wrapper = await mountPrep()
        ;(wrapper.vm as any).setMake(2, true)
        await flushPromises()
        ;(document.body.querySelector('[data-test="prep-change"]') as HTMLElement).click()
        await flushPromises()
        const input = document.body.querySelector('[data-test="prep-edit-fields"] .prep-servings input') as HTMLInputElement
        input.value = '3'
        input.dispatchEvent(new Event('input'))
        input.dispatchEvent(new Event('change'))
        await flushPromises()
        expect((wrapper.vm as any).pendingServings[2]).toBe(3)

        await wrapper.setProps({servings: 4})

        expect((wrapper.vm as any).pendingServings[2]).toBe(3)
    })

    // each sub-recipe costs a recipe and a plan lookup; one after another that is a visible wait when opening the dialog
    it('looks up all sub-recipes together, not one after another', async () => {
        const subs = [makeRecipe({id: 2, name: 'Simple syrup', servings: 4}), makeRecipe({id: 3, name: 'Lime cordial', servings: 2})]
        const started: number[] = []
        const release: Array<() => void> = []
        apiMock.apiRecipeRetrieve.mockImplementation(({id}: any) => {
            if (id === 1) return Promise.resolve(makeRecipe({id: 1, name: 'Daiquiri', servings: 1, steps: []}))
            started.push(id)
            return new Promise(resolve => release.push(() => resolve(subs.find(r => r.id === id))))
        })
        apiMock.apiRecipeRelatedList.mockResolvedValue(subs.map(r => ({id: r.id, name: r.name})))
        const pinia = createPinia()
        setActivePinia(pinia)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        wrappers.push(mount(MealPlanPrepSection, {
            attachTo: document.body,
            props: {recipe: makeRecipeOverview({id: 1, name: 'Daiquiri'}), servings: 2, fromDate: DISH_DATE, mealType, dishName: 'Daiquiri'},
            global: {plugins: [pinia, i18n]},
        }))
        await flushPromises()

        expect(started.sort()).toEqual([2, 3])  // both asked for before either has answered
        release.forEach(r => r())
        await flushPromises()
    })

    it('hands what it loaded to the Shopping tab, so that does not fetch it all again', async () => {
        const wrapper = await mountPrep()

        const loaded = (wrapper.vm as any).loaded
        expect(loaded.dish.id).toBe(1)
        expect(loaded.related.map((r: any) => r.id)).toEqual([2])
    })

    // the plans of all the sub-recipes are asked for together (the store's one batched request), not once per sub-recipe
    it('asks for the plans of all the sub-recipes in one request', async () => {
        const subs = [makeRecipe({id: 2, name: 'Simple syrup', servings: 4}), makeRecipe({id: 3, name: 'Lime cordial', servings: 2})]
        await mountPrep({related: subs})

        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
        expect(apiMock.apiMealPlanList).toHaveBeenCalledWith({recipe: ['2', '3'], fromDate: DateTime.now().toISODate(), toDate: '2026-11-26', pageSize: 200})
    })

    it('does not load everything again after saving, and lists what it just made as an existing plan', async () => {
        const wrapper = await mountPrep()
        ;(wrapper.vm as any).setMake(2, true)
        const retrieved = apiMock.apiRecipeRetrieve.mock.calls.length
        const planLookups = apiMock.apiMealPlanList.mock.calls.length

        await (wrapper.vm as any).commit()
        await flushPromises()

        expect(apiMock.apiRecipeRetrieve.mock.calls.length).toBe(retrieved)
        expect(apiMock.apiMealPlanList.mock.calls.length).toBe(planLookups)
        expect((wrapper.vm as any).rows[0].planned.map((p: any) => p.id)).toEqual([900])
        expect((wrapper.vm as any).rows[0].entries).toHaveLength(0)
        expect((wrapper.vm as any).madeRecipeIds).toEqual([])
    })

    // opening is where the choice between adding to a plan and making a new one is made, so it must not rest on a copy another
    // device may have made out of date: it asks fresh, though the store already holds the plans (moving the dish and saving use them)
    it('asks the server fresh each time it opens, though the store already holds the plans', async () => {
        const pinia = createPinia()
        await mountPrep({pinia})
        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)

        await mountPrep({pinia})

        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
    })

    it('shows nothing for a recipe without sub-recipes', async () => {
        const wrapper = await mountPrep({related: []})

        expect((wrapper.vm as any).rows).toHaveLength(0)
        expect(document.body.textContent).not.toContain('Simple syrup')
    })

    it('lists each sub-recipe', async () => {
        await mountPrep()

        expect(document.body.textContent).toContain('Simple syrup')

        wrappers.pop()!.unmount()
        const wrapper = await mountPrep({related: [makeRecipe({id: 2, name: 'Simple syrup', servings: 4}), makeRecipe({id: 3, name: 'Lime cordial', servings: 2})]})
        expect(wrapper.findAll('[data-test="prep-row"]').map(r => [r.attributes('data-recipe-id'), r.find('.flex-grow-1').text()]))
            .toEqual([['2', 'Simple syrup'], ['3', 'Lime cordial']])
    })

    it('looks for the sub-recipe on the plan from today up to the dish\'s date', async () => {
        await mountPrep()

        expect(apiMock.apiMealPlanList).toHaveBeenCalledWith({recipe: ['2'], fromDate: DateTime.now().toISODate(), toDate: '2026-11-26', pageSize: 200})
    })

    // a failure part-way left every choice pending, so saving again made the first entries twice
    it('says that an entry could not be made, and makes only that one on the next try', async () => {
        addError.mockClear()
        const wrapper = await mountPrep({related: [makeRecipe({id: 2, name: 'Simple syrup', servings: 4}), makeRecipe({id: 3, name: 'Lime cordial', servings: 2})]})
        ;(wrapper.vm as any).setMake(2, true)
        ;(wrapper.vm as any).setMake(3, true)
        apiMock.apiMealPlanCreate.mockImplementationOnce(({mealPlan}: any) => Promise.resolve({...mealPlan, id: 901}))
            .mockImplementationOnce(() => Promise.reject(new Error('boom')))

        await expect((wrapper.vm as any).commit()).rejects.toMatchObject({touched: [{id: 901}]})
        await (wrapper.vm as any).commit()

        expect(addError).toHaveBeenCalled()
        expect(apiMock.apiMealPlanCreate.mock.calls.map((c: any[]) => c[0].mealPlan.recipe.id)).toEqual([2, 3, 3])
    })

    it('creates nothing when Make is left at No', async () => {
        const wrapper = await mountPrep()

        await (wrapper.vm as any).commit()

        expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()
        expect(apiMock.apiMealPlanPartialUpdate).not.toHaveBeenCalled()
    })

    it('makes Yes create a prep entry on the dish\'s day, scaled to the dish, with its note', async () => {
        const wrapper = await mountPrep()

        ;(wrapper.vm as any).setMake(2, true)
        await (wrapper.vm as any).commit()

        expect(apiMock.apiMealPlanCreate).toHaveBeenCalledTimes(1)
        const sent = apiMock.apiMealPlanCreate.mock.calls[0][0].mealPlan
        expect(sent.recipe.id).toBe(2)
        expect(sent.servings).toBe(8)  // 4 servings of syrup x the dish's factor of 2
        expect(sent.fromDate).toEqual(DISH_DATE)
        expect(sent.toDate).toEqual(DISH_DATE)
        expect(sent.mealType).toEqual(mealType)
        expect(sent.note).toBe('for Daiquiri 11/26')
        // its shopping lines come from what is ticked on the Shopping tab, never from the server adding them
        expect(sent.addshopping).toBeUndefined()
    })

    it('never asks the server to add shopping lines for a prep entry, whatever the dish does', async () => {
        const wrapper = await mountPrep()

        ;(wrapper.vm as any).setMake(2, true)
        await (wrapper.vm as any).commit()

        expect(apiMock.apiMealPlanCreate.mock.calls[0][0].mealPlan.addshopping).toBeUndefined()
    })

    it('scales a step-embedded recipe by the fraction the step uses', async () => {
        const wrapper = await mountPrep({dishSteps: [makeStep({id: 5, stepRecipe: 2, stepRecipeScale: 0.5, ingredients: []})]})

        ;(wrapper.vm as any).setMake(2, true)
        await (wrapper.vm as any).commit()

        expect(apiMock.apiMealPlanCreate.mock.calls[0][0].mealPlan.servings).toBe(4)  // 4 x 2 x 0.5
    })

    it('reports the servings of a pending prep entry, for the Shopping tab to scale its ingredients to', async () => {
        const wrapper = await mountPrep()
        expect((wrapper.vm as any).pendingServings).toEqual({})

        ;(wrapper.vm as any).setMake(2, true)
        expect((wrapper.vm as any).pendingServings).toEqual({2: 8})  // 4 servings of syrup x the dish's factor of 2

        ;(wrapper.vm as any).setMake(2, false)
        expect((wrapper.vm as any).pendingServings).toEqual({})
    })

    it('reports a sub-recipe as made once Yes is chosen, and not when it is left at No', async () => {
        const wrapper = await mountPrep()
        expect((wrapper.vm as any).madeRecipeIds).toEqual([])

        ;(wrapper.vm as any).setMake(2, true)
        expect((wrapper.vm as any).madeRecipeIds).toEqual([2])

        ;(wrapper.vm as any).setMake(2, false)
        expect((wrapper.vm as any).madeRecipeIds).toEqual([])
    })

    // The row is the same as on the shopping dialog: the recipe's name and one Prep button. Turned on, it shows one line (day and servings)
    // with a way to change them, instead of the editing fields.
    describe('the row', () => {
        const row = (id = 2) => document.body.querySelector(`[data-test="prep-row"][data-recipe-id="${id}"]`) as HTMLElement
        const button = (id = 2) => row(id).querySelector('[data-test="prep-button"]') as HTMLElement

        it('names the step a step-embedded recipe comes from, as on the shopping dialog', async () => {
            await mountPrep({dishSteps: [makeStep({id: 4, ingredients: []}), makeStep({id: 5, stepRecipe: 2, stepRecipeScale: 1, ingredients: []})]})

            expect(row().textContent).toContain('Step 2: Simple syrup')
        })

        it('does not name a step for a food made from a recipe', async () => {
            await mountPrep({dishSteps: [makeStep({id: 5, ingredients: [makeIngredient({food: makeFood({id: 12, name: 'Simple syrup', recipe: {id: 2, name: 'Simple syrup', url: ''}})})]})]})

            expect(row().textContent).not.toContain('Step')
        })

        it('has the shared Prep button, off at first', async () => {
            await mountPrep()

            expect(button().textContent?.trim()).toBe('Prep')
            expect(button().getAttribute('aria-pressed')).toBe('false')
            expect(row().querySelector('[data-test="prep-new-entry"]')).toBeNull()
        })

        it('turns on with the button, which then says Shop for a food that is a recipe', async () => {
            const wrapper = await mountPrep({dishSteps: [makeStep({id: 5, ingredients: [makeIngredient({food: makeFood({id: 12, name: 'Simple syrup', recipe: {id: 2, name: 'Simple syrup', url: ''}})})]})]})

            button().click()
            await flushPromises()

            expect((wrapper.vm as any).madeRecipeIds).toEqual([2])
            expect(button().textContent?.trim()).toBe('Shop')
        })

        it('says Skip for a recipe a step embeds, which has no line to go back to', async () => {
            await mountPrep({dishSteps: [makeStep({id: 5, stepRecipe: 2, stepRecipeScale: 1, ingredients: []})]})

            button().click()
            await flushPromises()

            expect(button().textContent?.trim()).toBe('Skip')
        })

        it('shows one line with the day and the servings once on, not the fields', async () => {
            await mountPrep()
            button().click()
            await flushPromises()

            const summary = document.body.querySelector('[data-test="prep-summary"]') as HTMLElement
            expect(summary.textContent).toContain('Thu 11/26')
            expect(document.body.querySelector('[data-test="prep-edit-fields"]')).toBeNull()
        })

        it('opens the fields from Change, and closes them again', async () => {
            await mountPrep()
            button().click()
            await flushPromises()

            ;(document.body.querySelector('[data-test="prep-change"]') as HTMLElement).click()
            await flushPromises()
            expect(document.body.querySelector('[data-test="prep-edit-fields"]')).not.toBeNull()

            ;(document.body.querySelector('[data-test="prep-change"]') as HTMLElement).click()
            await flushPromises()
            expect(document.body.querySelector('[data-test="prep-edit-fields"]')).toBeNull()
        })

        it('goes off again with the button, taking the entry with it', async () => {
            const wrapper = await mountPrep()
            button().click()
            await flushPromises()

            button().click()
            await flushPromises()

            expect((wrapper.vm as any).madeRecipeIds).toEqual([])
            expect(document.body.querySelector('[data-test="prep-summary"]')).toBeNull()
        })

        it('has a help button, which opens its note on request', async () => {
            await mountPrep()
            expect(document.body.querySelector('[data-test="prep-help-text"]')).toBeNull()

            ;(document.body.querySelector('[data-test="prep-help"]') as HTMLElement).click()
            await flushPromises()

            expect(document.body.querySelector('[data-test="prep-help-text"]')).not.toBeNull()
            expect(document.body.querySelector('[data-test="prep-help-text"]')!.textContent).toContain('PrepHelp')
            expect(document.body.querySelector('[data-test="prep-help"]')!.getAttribute('aria-expanded')).toBe('true')

            ;(document.body.querySelector('[data-test="prep-help"]') as HTMLElement).click()
            await flushPromises()
            expect(document.body.querySelector('[data-test="prep-help-text"]')).toBeNull()
            expect(document.body.querySelector('[data-test="prep-help"]')!.getAttribute('aria-expanded')).toBe('false')
        })
    })

    // the other prep call: adding servings to a plan that is there, which done twice would add them twice
    it('after adding to a second plan failed, adds only to that one on the next try', async () => {
        const plan = (id: number, recipeId: number, servings: number) => makeMealPlan({id, recipe: makeRecipeOverview({id: recipeId}), servings, note: '',
            fromDate: new Date(2026, 10, 25, 12, 0)})
        apiMock.apiMealPlanList.mockResolvedValue({results: [plan(77, 2, 8), plan(78, 3, 4)]})
        const wrapper = await mountPrep({related: [makeRecipe({id: 2, name: 'Simple syrup', servings: 4}), makeRecipe({id: 3, name: 'Lime cordial', servings: 2})]})
        ;(wrapper.vm as any).setMake(2, true)
        ;(wrapper.vm as any).setMake(3, true)
        const failure = new Error('boom')
        addError.mockClear()
        apiMock.apiMealPlanPartialUpdate.mockImplementationOnce(({id, patchedMealPlan}: any) => Promise.resolve({id, ...patchedMealPlan}))
            .mockImplementationOnce(() => Promise.reject(failure))

        await expect((wrapper.vm as any).commit()).rejects.toMatchObject({touched: [{id: 77}]})
        await (wrapper.vm as any).commit()

        expect(addError.mock.calls.map((c: any[]) => c[1])).toEqual([failure])
        expect(apiMock.apiMealPlanPartialUpdate.mock.calls.map((c: any[]) => c[0].id)).toEqual([77, 78, 78])
        expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()
    })

    describe('a sub-recipe that is already planned', () => {
        const planned = makeMealPlan({id: 77, recipe: makeRecipeOverview({id: 2, name: 'Simple syrup'}), servings: 8, note: 'for Pink Flag 11/27',
            fromDate: new Date(2026, 10, 25, 12, 0)})

        beforeEach(() => {
            apiMock.apiMealPlanList.mockResolvedValue({results: [planned]})
        })

        it('lists the planned entry in place of the Make question', async () => {
            const wrapper = await mountPrep()

            const row = (wrapper.vm as any).rows[0]
            expect(row.planned.map((p: any) => p.id)).toEqual([77])
            expect(document.body.textContent).toContain('for Pink Flag 11/27')
        })

        const sectionRow = () => document.body.querySelector('[data-test="prep-row"][data-recipe-id="2"]') as HTMLElement
        const prepButton = () => sectionRow().querySelector('[data-test="prep-button"]') as HTMLElement
        const increase = (planId = 77) => sectionRow().querySelector(`[data-test="prep-increase"][data-plan-id="${planId}"]`) as HTMLElement | null
        const newPlan = () => sectionRow().querySelector('[data-test="prep-new-plan"]') as HTMLElement | null
        // the choices are one list of radios: each existing plan, then Create new plan
        const radio = (el: HTMLElement | null) => el?.querySelector('input') as HTMLInputElement | null
        const isOn = (el: HTMLElement | null) => radio(el)?.checked ?? false
        const pressPrep = async () => { prepButton().click(); await flushPromises() }
        const press = async (el: HTMLElement | null) => { (el!.tagName === 'INPUT' ? el! : radio(el)!).click(); await flushPromises() }

        it('lists the existing plans under a heading, and starts with Prep off like any other recipe', async () => {
            const wrapper = await mountPrep()

            expect(sectionRow().textContent).toContain('Existing plans')
            expect(prepButton().getAttribute('aria-pressed')).toBe('false')
            expect(increase()).toBeNull()  // the choice only appears once Prep is on
            expect(newPlan()).toBeNull()
            expect((wrapper.vm as any).madeRecipeIds).toEqual([])
            expect((wrapper.vm as any).plannedRecipeIds).toEqual([])
            await (wrapper.vm as any).commit()
            expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()
            expect(apiMock.apiMealPlanPartialUpdate).not.toHaveBeenCalled()
        })

        it('offers two choices once Prep is on, and starts on Increase this plan', async () => {
            const wrapper = await mountPrep()

            await pressPrep()

            expect(isOn(increase())).toBe(true)
            expect(isOn(newPlan())).toBe(false)
            expect((wrapper.vm as any).madeRecipeIds).toEqual([2])
            // the existing plan's own list is what grows, so there is nothing to tick for it on the Shopping tab
            expect((wrapper.vm as any).plannedRecipeIds).toEqual([2])
            expect((wrapper.vm as any).pendingServings).toEqual({})
            expect(sectionRow().textContent).toContain('8 → 16 servings')
        })

        it('always has one of the two chosen: pressing the chosen one again keeps it', async () => {
            await mountPrep()
            await pressPrep()

            await press(increase())

            expect(isOn(increase())).toBe(true)
        })

        it('Create new plan takes over from Increase, with its own day and servings', async () => {
            const wrapper = await mountPrep()
            await pressPrep()

            await press(newPlan())

            expect(isOn(newPlan())).toBe(true)
            expect(isOn(increase())).toBe(false)
            expect(sectionRow().textContent).toContain('New plan')
            expect(sectionRow().textContent).not.toContain('8 → ')
            expect((wrapper.vm as any).plannedRecipeIds).toEqual([])
            expect((wrapper.vm as any).pendingServings).toEqual({2: 8})
        })

        it('Increase takes over again from Create new plan, and the new entry goes', async () => {
            const wrapper = await mountPrep()
            await pressPrep()
            await press(newPlan())

            await press(increase())

            expect(isOn(increase())).toBe(true)
            expect(sectionRow().querySelector('[data-test="prep-new-entry"]')).toBeNull()
            expect((wrapper.vm as any).pendingServings).toEqual({})
        })

        it('turning Prep off drops the choice, and nothing is saved', async () => {
            const wrapper = await mountPrep()
            await pressPrep()
            await pressPrep()

            expect(increase()).toBeNull()
            expect((wrapper.vm as any).madeRecipeIds).toEqual([])
            await (wrapper.vm as any).commit()
            expect(apiMock.apiMealPlanPartialUpdate).not.toHaveBeenCalled()
            expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()
        })

        it('saves Increase as the existing entry plus the amount, with the dish in its note', async () => {
            const wrapper = await mountPrep()
            await pressPrep()

            await (wrapper.vm as any).commit()

            expect(apiMock.apiMealPlanPartialUpdate).toHaveBeenCalledWith({
                id: 77,
                patchedMealPlan: {servings: 16, note: 'for Pink Flag 11/27; Daiquiri 11/26'},
            })
            expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()
        })

        it('saves Create new plan as a new entry and leaves the existing one alone', async () => {
            const wrapper = await mountPrep()
            await pressPrep()
            await press(newPlan())

            await (wrapper.vm as any).commit()

            expect(apiMock.apiMealPlanCreate).toHaveBeenCalledTimes(1)
            expect(apiMock.apiMealPlanPartialUpdate).not.toHaveBeenCalled()
        })

        it('follows the dish servings while Increase is chosen', async () => {
            const wrapper = await mountPrep()
            await pressPrep()

            await wrapper.setProps({servings: 4})
            await flushPromises()

            expect(sectionRow().textContent).toContain('8 → 24 servings')  // 8 planned + 16 for 4 dish servings
        })

        it('starts on the latest plan on or before the dish when there are several, each with its own Increase', async () => {
            const earlier = makeMealPlan({id: 76, recipe: makeRecipeOverview({id: 2, name: 'Simple syrup'}), servings: 4, note: '', fromDate: new Date(2026, 10, 24, 12, 0)})
            apiMock.apiMealPlanList.mockResolvedValue({results: [earlier, planned]})
            await mountPrep()
            await pressPrep()

            expect(isOn(increase(77))).toBe(true)
            expect(isOn(increase(76))).toBe(false)
            expect(newPlan()).not.toBeNull()
            expect(sectionRow().querySelectorAll('[data-test="prep-new-plan"]')).toHaveLength(1)
        })

        // primary for increasing the plan that is there, secondary for creating another; the chosen one is solid, the other tonal
        it('is one list of radios: each existing plan, then Create new plan, with no button repeated per plan', async () => {
            const earlier = makeMealPlan({id: 76, recipe: makeRecipeOverview({id: 2, name: 'Simple syrup'}), servings: 4, note: '', fromDate: new Date(2026, 10, 24, 12, 0)})
            apiMock.apiMealPlanList.mockResolvedValue({results: [earlier, planned]})
            await mountPrep()
            await pressPrep()

            const radios = [...sectionRow().querySelectorAll('input[type="radio"]')]
            expect(radios).toHaveLength(3)  // two plans and Create new plan
            expect(sectionRow().querySelector('[role="radiogroup"]')).not.toBeNull()
            expect(sectionRow().textContent).not.toContain('Increase this plan')
            expect(sectionRow().textContent).toContain('Create new plan')
        })

        it('keeps Edit on each existing plan', async () => {
            const wrapper = await mountPrep()

            expect(sectionRow().querySelector('[data-test="prep-edit"]')).not.toBeNull()

            ;(sectionRow().querySelector('[data-test="prep-edit"]') as HTMLElement).click()
            await flushPromises()
            const editor = wrapper.findComponent({name: 'ModelEditDialog'})
            expect(editor.props('model')).toBe('MealPlan')
            expect(editor.props('itemId')).toBe(77)

            // closing it asks for the plans again, since its own editor may have changed one
            const asked = apiMock.apiMealPlanList.mock.calls.length
            editor.vm.$emit('update:modelValue', false)
            await flushPromises()
            expect(wrapper.findComponent({name: 'ModelEditDialog'}).exists()).toBe(false)
            expect(apiMock.apiMealPlanList.mock.calls.length).toBe(asked + 1)
        })

        it('does nothing when the existing batch is left as it is', async () => {
            const wrapper = await mountPrep()

            await (wrapper.vm as any).commit()

            expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()
            expect(apiMock.apiMealPlanPartialUpdate).not.toHaveBeenCalled()
        })

        it('adds servings to the entry and the dish to its note when saved', async () => {
            const wrapper = await mountPrep()

            ;(wrapper.vm as any).addServings(77, 3)
            await (wrapper.vm as any).commit()

            expect(apiMock.apiMealPlanPartialUpdate).toHaveBeenCalledWith({
                id: 77,
                patchedMealPlan: {servings: 11, note: 'for Pink Flag 11/27; Daiquiri 11/26'},
            })
        })

        it('starts the amount to add at the sub-recipe scaled to the dish', async () => {
            const wrapper = await mountPrep()

            expect((wrapper.vm as any).rows[0].defaultServings).toBe(8)
        })

        it('adds another entry on a day of its choosing', async () => {
            const wrapper = await mountPrep()

            ;(wrapper.vm as any).addEntry(2)
            await (wrapper.vm as any).commit()

            expect(apiMock.apiMealPlanCreate).toHaveBeenCalledTimes(1)
            expect(apiMock.apiMealPlanCreate.mock.calls[0][0].mealPlan.servings).toBe(8)
        })
    })
    // the plans that count are the ones from today up to the dish's day, so moving the dish changes which ones those are
    describe('when the dish is moved to another day', () => {
        const syrupOn28 = makeMealPlan({id: 78, recipe: makeRecipeOverview({id: 2, name: 'Simple syrup'}), servings: 4, note: 'for Punch 11/28', fromDate: new Date(2026, 10, 28, 12, 0)})

        it('looks again for existing plans, so one on a day it now reaches is listed', async () => {
            const wrapper = await mountPrep()
            expect((wrapper.vm as any).rows[0].planned).toHaveLength(0)
            apiMock.apiMealPlanList.mockResolvedValue({results: [syrupOn28]})

            await wrapper.setProps({fromDate: new Date(2026, 10, 29, 12, 0)})
            await flushPromises()

            expect(apiMock.apiMealPlanList).toHaveBeenLastCalledWith({recipe: ['2'], fromDate: DateTime.now().toISODate(), toDate: '2026-11-29', pageSize: 200})
            expect((wrapper.vm as any).rows[0].planned.map((p: any) => p.id)).toEqual([78])
            expect(document.body.textContent).toContain('Existing plans')
        })

        it('does not ask again for a change of time within the same day', async () => {
            const wrapper = await mountPrep()
            const asked = apiMock.apiMealPlanList.mock.calls.length

            await wrapper.setProps({fromDate: new Date(2026, 10, 26, 18, 30)})
            await flushPromises()

            expect(apiMock.apiMealPlanList.mock.calls.length).toBe(asked)
        })

        it('moves an increase whose plan is no longer reached to a new plan, when no other plan is left', async () => {
            apiMock.apiMealPlanList.mockResolvedValue({results: [syrupOn28]})
            const wrapper = await mountPrep({props: {fromDate: new Date(2026, 10, 29, 12, 0)}})
            ;(wrapper.vm as any).setMake(2, true)
            expect((wrapper.vm as any).plannedRecipeIds).toEqual([2])
            apiMock.apiMealPlanList.mockResolvedValue({results: []})

            await wrapper.setProps({fromDate: new Date(2026, 10, 27, 12, 0)})
            await flushPromises()

            expect((wrapper.vm as any).rows[0].planned).toHaveLength(0)
            expect((wrapper.vm as any).plannedRecipeIds).toEqual([])
            expect((wrapper.vm as any).rows[0].entries).toHaveLength(1)  // still on, now as a new plan
        })

        it('moves a new plan that was not given a day of its own along with the dish', async () => {
            const wrapper = await mountPrep()
            ;(wrapper.vm as any).setMake(2, true)

            await wrapper.setProps({fromDate: new Date(2026, 10, 29, 12, 0)})
            await flushPromises()

            expect((wrapper.vm as any).rows[0].entries[0].date.getTime()).toBe(new Date(2026, 10, 29, 12, 0).getTime())
        })
    })
})
