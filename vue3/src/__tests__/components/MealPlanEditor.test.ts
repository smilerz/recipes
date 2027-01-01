/**
 * #21: clearing the Date field (v-date-input emits an empty array, not null) crashed
 * Save with `Cannot read properties of undefined (reading 'toISOString')`. updateDate()'s
 * guard checked `dateRangeValue.value != null`, which an empty array passes, so
 * editingObj.fromDate got set to `dateRangeValue.value[0]` (undefined) instead of hitting
 * the existing "Missing Date" warning branch.
 */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {reactive} from 'vue'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeMealPlan, makeRecipeOverview} from '@/__tests__/factories'
import {useMessageStore} from '@/stores/MessageStore'
import {useMealPlanStore} from '@/stores/MealPlanStore'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

vi.mock('@/openapi', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/openapi')>()
    return {
        ...actual,
        ApiApi: class {constructor() { return apiMock }},
    }
})

vi.mock('@vueuse/core', async (importOriginal) => {
    const {ref} = await import('vue')
    return {
        ...(await importOriginal<typeof import('@vueuse/core')>()),
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vue-i18n')>()),
    useI18n: () => ({t: (key: string) => key}),
}))

vi.mock('vue-router', () => ({
    useRouter: () => ({push: vi.fn().mockResolvedValue(undefined)}),
}))

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({value: false}),
}))

import MealPlanEditor from '@/components/model_editors/MealPlanEditor.vue'
import ModelEditorBase from '@/components/model_editors/ModelEditorBase.vue'

function mountEditor(item: any) {
    const pinia = createPinia()
    setActivePinia(pinia)

    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(MealPlanEditor, {
        props: {item},
        global: {
            plugins: [pinia, i18n],
            stubs: {
                ModelEditorBase: {
                    template: '<div><button class="save-btn" @click="$emit(\'save\')" /><slot name="toolbar" /><slot name="body"><slot /></slot></div>',
                    emits: ['save'],
                },
                ModelSelect: {template: '<div class="stub-model-select"/>'},
                RecipeCard: {props: {recipe: Object, servings: Number, showOpenButton: Boolean, linkTarget: String}, template: '<div class="stub-recipe-card" :data-open-button="String(showOpenButton)" :data-target="linkTarget"/>'},
                ClosableHelpAlert: {template: '<div class="stub-help-alert"/>'},
                RecipeShoppingPreview: {
                    props: {madeRecipeIds: Array, lockedRecipeIds: Array, prepServings: Object, prepEntryFor: Function}, emits: ['make', 'update:servings', 'update:dirty'],
                    template: '<div class="stub-recipe-shopping-preview" :data-made="JSON.stringify(madeRecipeIds)" :data-locked="JSON.stringify(lockedRecipeIds)" :data-servings="JSON.stringify(prepServings)"/>',
                },
                MealPlanPrepSection: {
                    template: '<div class="stub-prep-section"/>',
                    computed: {madeRecipeIds: () => prepMade, plannedRecipeIds: () => prepPlanned, pendingServings: () => prepPending},
                    methods: {commit: (...args: any[]) => prepCommit(...args), setMake: (...args: any[]) => prepSetMake(...args)},
                },
            },
        },
    })
}

// the sub-recipes section's commit, which the editor calls once the dish itself has been saved
const prepCommit = vi.fn()
// and the recipes its Yes choices (and planned entries) make, which the Shopping tab needs to know
let prepMade: number[] = []
let prepPlanned: number[] = []
let prepPending: Record<number, number> = {}
const prepSetMake = vi.fn()

describe('MealPlanEditor', () => {
    beforeEach(() => {
        resetApiMock()
        prepCommit.mockReset()
        prepCommit.mockResolvedValue([])
        prepMade = []
        prepPlanned = []
        prepPending = {}
        prepSetMake.mockReset()
    })

    // the card itself is the link, so a separate book button beside the name is redundant
    it('shows the recipe card, which opens the recipe in a new tab, without a separate book button', async () => {
        // planned servings unlike the recipe's own, so it shows which of the two the card gets
        const w = mountEditor(makeMealPlan({servings: 6, recipe: makeRecipeOverview({id: 7, servings: 4})}))
        await flushPromises()

        const card = w.find('.stub-recipe-card')
        expect(card.exists()).toBe(true)
        expect(card.attributes('data-open-button')).toBe('false')
        expect(card.attributes('data-target')).toBe('_blank')
        // of the dish's recipe, at the servings planned
        const props = (w.findComponent('.stub-recipe-card') as any).props()
        expect(props.recipe.id).toBe(7)
        expect(props.servings).toBe((w.vm as any).editingObj.servings)
        expect(props.servings).toBe(6)
    })

    it('clearing the date (empty array, not null) does not corrupt fromDate and warns instead of crashing (#21)', async () => {
        const item = makeMealPlan({id: 8, fromDate: new Date('2026-05-11T14:45:00'), toDate: new Date('2026-05-11T14:45:00')})
        const w = mountEditor(item)
        await flushPromises()

        expect((w.vm as any).editingObj.fromDate).toBeInstanceOf(Date)

        // simulate the user clearing the v-date-input: it emits [], not null
        ;(w.vm as any).dateRangeValue = []
        ;(w.vm as any).updateDate()
        await flushPromises()

        expect((w.vm as any).editingObj.fromDate, 'fromDate must not become undefined').toBeInstanceOf(Date)
        expect((w.vm as any).editingObj.fromDate.toDateString()).toBe(new Date(2026, 4, 11).toDateString())
        expect((w.vm as any).editingObj.toDate.toDateString()).toBe(new Date(2026, 4, 11).toDateString())

        const messageStore = useMessageStore()
        expect(messageStore.messages.some(m => m.msg.text === 'Missing Date'), 'should warn instead of silently corrupting the date').toBe(true)

        w.unmount()
    })

    it('saving after clearing-then-recovering the date does not throw (#21)', async () => {
        const item = makeMealPlan({id: 8, fromDate: new Date('2026-05-11T14:45:00'), toDate: new Date('2026-05-11T14:45:00')})
        ;(apiMock as any).apiMealPlanUpdate = vi.fn().mockResolvedValue(item)
        const w = mountEditor(item)
        await flushPromises()

        ;(w.vm as any).dateRangeValue = []
        ;(w.vm as any).updateDate()
        await flushPromises()

        await w.find('.save-btn').trigger('click')
        await flushPromises()

        expect((apiMock as any).apiMealPlanUpdate).toHaveBeenCalled()
        const sentFromDate = ((apiMock as any).apiMealPlanUpdate as any).mock.calls[0][0].mealPlan.fromDate
        expect(sentFromDate).toBeInstanceOf(Date)
        expect(sentFromDate.toDateString()).toBe(new Date(2026, 4, 11).toDateString())

        w.unmount()
    })

    // #1 (revised after live feedback, three times now): the original fix auto-opened a preview
    // DIALOG on Shopping-tab navigation, which could silently attempt to save an unsaved plan and
    // surface a raw 400 if a required field (meal type) was missing. That became checking "Add to
    // Shopping" opens a dialog instead - redundant once the tab shows the identical preview
    // content inline (item 17). That became auto-switching to the tab (item 18) - user feedback
    // again: checking the box should just reveal the tab as reachable, not navigate there for the
    // user. The tab visibility can't rely solely on the tick past a save, though.
    it('reveals the Shopping tab without switching to it when Add to Shopping is checked', async () => {
        const item = makeMealPlan({id: 8, shopping: false})
        const w = mountEditor(item)
        await flushPromises()

        expect(w.findAll('.v-tab').some(t => t.text().includes('Shopping'))).toBe(false)

        ;(w.vm as any).addToShopping = true
        await flushPromises()

        expect((w.vm as any).tab).toBe('plan')
        expect(w.findAll('.v-tab').some(t => t.text().includes('Shopping'))).toBe(true)

        w.unmount()
    })

    it('forgets a ticked Add to Shopping when the editor switches to another plan', async () => {
        const w = mountEditor(null)
        await flushPromises()
        ;(w.vm as any).addToShopping = true
        await flushPromises()

        await w.setProps({item: makeMealPlan({id: 41, shopping: false})})
        await flushPromises()

        expect((w.vm as any).addToShopping).toBe(false)

        w.unmount()
    })

    it('makes the sub-recipe choices real once the dish is saved, and shows what they created on the plan', async () => {
        prepCommit.mockResolvedValue([makeMealPlan({id: 901, note: 'for Test Recipe 11/26'})])
        const created = makeMealPlan({id: 22})
        ;(apiMock as any).apiMealPlanCreate = vi.fn().mockResolvedValue(created)
        const w = mountEditor(null)
        await flushPromises()
        ;(w.vm as any).editingObj.recipe = created.recipe
        ;(w.vm as any).editingObj.mealType = created.mealType
        await flushPromises()

        expect(w.find('.stub-prep-section').exists()).toBe(true)
        await w.find('.save-btn').trigger('click')
        await flushPromises()

        expect((apiMock as any).apiMealPlanCreate).toHaveBeenCalled()
        expect(prepCommit).toHaveBeenCalledTimes(1)
        expect(useMealPlanStore().plans.get(901)?.note).toBe('for Test Recipe 11/26')

        w.unmount()
    })

    it('shows the sub-recipes as soon as a recipe is chosen, before a meal type is', async () => {
        const w = mountEditor(null)
        await flushPromises()
        ;(w.vm as any).editingObj.recipe = makeMealPlan().recipe
        ;(w.vm as any).editingObj.mealType = undefined
        await flushPromises()

        expect(w.find('.stub-prep-section').exists()).toBe(true)

        w.unmount()
    })

    // the box explained how to set up households, which is not about any field on this tab (that lives with the household settings)
    it('has no help box on the Details tab', async () => {
        const w = mountEditor(makeMealPlan({id: 8}))
        await flushPromises()

        expect(w.find('.stub-help-alert').exists()).toBe(false)
        expect(w.find('textarea').exists()).toBe(true)
        expect(w.find('.v-alert').exists()).toBe(false)

        w.unmount()
    })

    // the box said nothing about what is on the tab (how entries relate to a plan, and a setting elsewhere), so it was taken out
    it('has no help box on the Shopping tab', async () => {
        const w = mountEditor(makeMealPlan({id: 8, shopping: false}))
        await flushPromises()
        ;(w.vm as any).tab = 'shopping'
        await flushPromises()

        const tabContent = w.find('.stub-recipe-shopping-preview').element.parentElement!
        expect(tabContent.querySelector('.stub-help-alert')).toBeNull()
        expect(tabContent.querySelector('.v-alert')).toBeNull()
        expect(tabContent.children).toHaveLength(1)  // the preview and nothing beside it

        w.unmount()
    })

    it('tells the Shopping tab which sub-recipes the Prep section makes', async () => {
        prepMade = [2]
        const w = mountEditor(makeMealPlan({id: 8, shopping: false}))
        await flushPromises()
        ;(w.vm as any).tab = 'shopping'
        await flushPromises()

        expect(w.find('.stub-recipe-shopping-preview').attributes('data-made')).toBe('[2]')

        w.unmount()
    })

    it('makes the sub-recipe choices real when the Shopping tab saves a new dish to commit its entries', async () => {
        const created = makeMealPlan({id: 22})
        ;(apiMock as any).apiMealPlanCreate = vi.fn().mockResolvedValue(created)
        const w = mountEditor(null)
        await flushPromises()
        ;(w.vm as any).editingObj.recipe = created.recipe
        ;(w.vm as any).editingObj.mealType = created.mealType
        await flushPromises()

        await (w.vm as any).ensurePlanSaved()

        expect(prepCommit).toHaveBeenCalledTimes(1)

        w.unmount()
    })

    describe('the Shopping tab and the Prep section share one answer', () => {
        async function openShoppingTab(item = makeMealPlan({id: 8, shopping: false})) {
            const w = mountEditor(item)
            await flushPromises()
            ;(w.vm as any).tab = 'shopping'
            await flushPromises()
            return w
        }

        it('gives the Shopping tab what the Prep section knows: what is planned and the servings of what is still to be created', async () => {
            prepMade = [2, 3]
            prepPlanned = [3]
            prepPending = {2: 8}
            const w = await openShoppingTab()

            const preview = w.find('.stub-recipe-shopping-preview')
            expect(preview.attributes('data-made')).toBe('[2,3]')
            expect(preview.attributes('data-locked')).toBe('[3]')
            expect(preview.attributes('data-servings')).toBe('{"2":8}')

            w.unmount()
        })

        it('passes a Make answer given on the Shopping tab to the Prep section', async () => {
            const w = await openShoppingTab()

            ;(w.findComponent('.stub-recipe-shopping-preview') as any).vm.$emit('make', 2, true)

            expect(prepSetMake).toHaveBeenCalledWith(2, true)

            w.unmount()
        })

        it('finds the prep entry the Prep section created for a sub-recipe, for the Shopping tab to put its list on', async () => {
            prepCommit.mockResolvedValue([makeMealPlan({id: 901, recipe: makeRecipeOverview({id: 2})}), makeMealPlan({id: 902, recipe: makeRecipeOverview({id: 3})})])
            const w = await openShoppingTab()
            const prepEntryFor = (w.findComponent('.stub-recipe-shopping-preview') as any).props('prepEntryFor')
            expect(prepEntryFor(2)).toBeUndefined()  // nothing created yet

            await (w.vm as any).ensurePlanSaved()

            expect(prepEntryFor(2).id).toBe(901)
            expect(prepEntryFor(3).id).toBe(902)
            expect(prepEntryFor(4)).toBeUndefined()

            w.unmount()
        })

        it('creates the prep entries before the Shopping tab commits, also for a plan that already exists', async () => {
            const w = await openShoppingTab()

            const plan = await (w.vm as any).ensurePlanSaved()

            expect(plan.id).toBe(8)
            expect(prepCommit).toHaveBeenCalledTimes(1)
            expect(apiMock.apiMealPlanUpdate).not.toHaveBeenCalled()  // the dish itself is not saved again, only its prep entries created
            expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()

            w.unmount()
        })
    })

    it('does not make sub-recipe choices real when the dish itself fails to save', async () => {
        ;(apiMock as any).apiMealPlanCreate = vi.fn().mockRejectedValue(new Error('nope'))
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})  // the editor logs the failed save, as it should
        const w = mountEditor(null)
        await flushPromises()
        ;(w.vm as any).editingObj.recipe = makeMealPlan().recipe
        ;(w.vm as any).editingObj.mealType = makeMealPlan().mealType
        await flushPromises()

        await w.find('.save-btn').trigger('click')
        await flushPromises()

        expect(prepCommit).not.toHaveBeenCalled()
        expect(logged).toHaveBeenCalled()  // the failed save was reported, not swallowed
        logged.mockRestore()

        w.unmount()
    })

    it('keeps the Shopping tab visible after Save', async () => {
        const created = makeMealPlan({id: 22, shopping: false})
        ;(apiMock as any).apiMealPlanCreate = vi.fn().mockResolvedValue(created)
        const w = mountEditor(null)
        await flushPromises()
        ;(w.vm as any).editingObj.recipe = created.recipe
        ;(w.vm as any).editingObj.mealType = created.mealType
        ;(w.vm as any).addToShopping = true
        await flushPromises()

        await w.find('.save-btn').trigger('click')
        await flushPromises()

        expect(w.findAll('.v-tab').some(t => t.text().includes('Shopping'))).toBe(true)

        w.unmount()
    })

    it('shows no Shopping tab after saving a new dish without Add to Shopping', async () => {
        const created = makeMealPlan({id: 23, shopping: false})
        ;(apiMock as any).apiMealPlanCreate = vi.fn().mockResolvedValue(created)
        const w = mountEditor(null)
        await flushPromises()
        ;(w.vm as any).editingObj.recipe = created.recipe
        ;(w.vm as any).editingObj.mealType = created.mealType
        await flushPromises()

        await w.find('.save-btn').trigger('click')
        await flushPromises()

        expect((apiMock as any).apiMealPlanCreate).toHaveBeenCalledTimes(1)
        expect(w.findAll('.v-tab').map(t => t.text())).not.toContain('Shopping_list')

        w.unmount()
    })

    // The dialog's "created" event already persisted the shopping-list entries independently of
    // Save - the nested editingObj.shopping mutation shouldn't mark the whole plan as unsaved.
    it('creating the shopping list from the preview does not mark the plan as unsaved', async () => {
        const item = makeMealPlan({id: 10, shopping: false})
        ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: [], timestamp: new Date()})
        const w = mountEditor(item)
        await flushPromises()

        expect((w.vm as any).editingObjChanged).toBe(false)

        ;(w.vm as any).onShoppingCreated()
        await flushPromises()

        expect((w.vm as any).editingObj.shopping).toBe(true)
        expect((w.vm as any).editingObjChanged).toBe(false)

        w.unmount()
    })

    // ticks in the list that have not been added yet would be lost on closing, so they count as unsaved until they are added
    it('warns about ticks in the shopping list that have not been added yet', async () => {
        ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: [], timestamp: new Date()})
        const w = mountEditor(makeMealPlan({id: 10, shopping: false}))
        await flushPromises()

        ;(w.vm as any).tab = 'shopping'
        await flushPromises()
        ;(w.findComponent('.stub-recipe-shopping-preview') as any).vm.$emit('update:dirty', true)
        await flushPromises()
        expect(w.attributes('is-changed')).toBe('true')
        expect(w.emitted('changedState')?.at(-1)).toEqual([true])

        ;(w.vm as any).onShoppingCreated()
        await flushPromises()
        expect(w.attributes('is-changed')).toBe('false')
        expect(w.emitted('changedState')?.at(-1)).toEqual([false])
        w.unmount()
    })

    // If the user already made a genuine unsaved edit (e.g. changed the note) before creating the
    // shopping list from the preview, onShoppingCreated must not silently discard that dirty state -
    // it should restore whatever editingObjChanged was before its own nested mutation, not hardcode false.
    it('preserves a pre-existing unsaved change when creating the shopping list from the preview', async () => {
        const item = makeMealPlan({id: 11, shopping: false})
        ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: [], timestamp: new Date()})
        const w = mountEditor(item)
        await flushPromises()

        ;(w.vm as any).editingObj.note = 'unsaved note edit'
        await flushPromises()
        expect((w.vm as any).editingObjChanged).toBe(true)

        ;(w.vm as any).onShoppingCreated()
        await flushPromises()

        expect((w.vm as any).editingObj.shopping).toBe(true)
        expect((w.vm as any).editingObjChanged).toBe(true)

        w.unmount()
    })

    // The calendar's cart icon (MealPlanCalendarItem) reads the plan from MealPlanStore, not from the
    // editor. The preview persists the shopping list itself, so the editor flips its own copy to
    // shopping=true - the store's copy must follow or the plan never shows as part of a shopping list.
    it('marks the plan as having a shopping list in the meal plan store once the preview creates it', async () => {
        const item = makeMealPlan({id: 12, shopping: false})
        ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockResolvedValue({count: 0, next: null, previous: null, results: [], timestamp: new Date()})
        const w = mountEditor(item)
        await flushPromises()
        const store = useMealPlanStore()
        store.plans.set(12, makeMealPlan({id: 12, shopping: false}))

        ;(w.vm as any).onShoppingCreated()
        await flushPromises()

        expect(store.plans.get(12)?.shopping).toBe(true)

        w.unmount()
    })

    // The Plan tab's Servings and the Shopping tab's preview servings are one value: the preview was
    // never bound to the plan, so each tab kept its own number.
    it('keeps the Shopping tab preview servings in sync with the plan servings, in both directions', async () => {
        const item = makeMealPlan({id: 18, shopping: false, servings: 10})
        const w = mountEditor(item)
        await flushPromises()
        ;(w.vm as any).tab = 'shopping'
        await flushPromises()

        expect(w.findComponent('.stub-recipe-shopping-preview').attributes('servings')).toBe('10')

        ;(w.vm as any).editingObj.servings = 6
        await flushPromises()
        expect(w.findComponent('.stub-recipe-shopping-preview').attributes('servings')).toBe('6')

        ;(w.findComponent('.stub-recipe-shopping-preview') as any).vm.$emit('update:servings', 8)
        await flushPromises()
        expect((w.vm as any).editingObj.servings).toBe(8)

        w.unmount()
    })

    // On an existing plan the checkbox just reveals the Shopping tab - it must not count as an
    // unsaved edit and force the user to re-save a plan nothing changed on.
    it('ticking Add to Shopping on an existing plan does not mark the plan as unsaved', async () => {
        const item = makeMealPlan({id: 19, shopping: false})
        const w = mountEditor(item)
        await flushPromises()
        expect((w.vm as any).editingObjChanged).toBe(false)

        await w.find('[data-test="addshopping-checkbox"] input[type="checkbox"]').setValue(true)
        await flushPromises()

        expect(w.findAll('.v-tab').some(t => t.text().includes('Shopping'))).toBe(true)
        expect((w.vm as any).editingObjChanged).toBe(false)

        w.unmount()
    })

    it('keeps an existing unsaved edit when Add to Shopping is ticked on an existing plan', async () => {
        const item = makeMealPlan({id: 20, shopping: false})
        const w = mountEditor(item)
        await flushPromises()
        ;(w.vm as any).editingObj.note = 'unsaved note edit'
        await flushPromises()
        expect((w.vm as any).editingObjChanged).toBe(true)

        await w.find('[data-test="addshopping-checkbox"] input[type="checkbox"]').setValue(true)
        await flushPromises()

        expect((w.vm as any).editingObjChanged).toBe(true)

        w.unmount()
    })

    // The Shopping tab used to embed the global ShoppingListView (loading the whole household
    // list); it now fetches just this plan's entries directly for the shared preview component.
    describe('loading scoped shopping entries', () => {
        it('fetches entries scoped to this plan when switching to the Shopping tab', async () => {
            const item = makeMealPlan({id: 20, shopping: true})
            ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockResolvedValue({count: 1, next: null, previous: null, results: [{id: 501}], timestamp: new Date()})
            const w = mountEditor(item)
            await flushPromises()

            ;(w.vm as any).tab = 'shopping'
            await flushPromises()

            expect((apiMock as any).apiShoppingListEntryList).toHaveBeenCalledWith(expect.objectContaining({mealplan: 20}))
            expect((w.vm as any).shoppingEntries).toEqual([{id: 501}])

            w.unmount()
        })

        it('loads entries immediately once the preview commits, without waiting for a tab switch', async () => {
            const item = makeMealPlan({id: 21, shopping: false})
            ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockResolvedValue({count: 1, next: null, previous: null, results: [{id: 900}], timestamp: new Date()})
            const w = mountEditor(item)
            await flushPromises()

            ;(w.vm as any).onShoppingCreated()
            await flushPromises()

            expect((apiMock as any).apiShoppingListEntryList).toHaveBeenCalledWith(expect.objectContaining({mealplan: 21}))
            expect((w.vm as any).shoppingEntries).toEqual([{id: 900}])

            w.unmount()
        })
    })

    // Live-testing #1 surfaced a real bug: switching to the Shopping tab on a brand-new plan
    // with no meal type yet auto-attempted a save, hit the backend's required-field validation,
    // and dumped a raw 400 on the user. Redesigned per user feedback: the "Add to Shopping"
    // checkbox is the single trigger (both new and existing plans); it only stages the preview
    // (needs the recipe, not a saved plan), so there's no precondition to gate on anymore. The
    // Shopping tab stays hidden until the checkbox is checked or a list already exists, so it's
    // never a dead end and never silently saves.
    describe('Add to Shopping checkbox + Shopping tab gating', () => {
        it('shows the checkbox for an existing plan with a recipe and no shopping list yet', async () => {
            const item = makeMealPlan({id: 12, shopping: false})
            const w = mountEditor(item)
            await flushPromises()

            expect(w.find('[data-test="addshopping-checkbox"]').exists()).toBe(true)
        })

        it('hides the checkbox once a shopping list already exists', async () => {
            const item = makeMealPlan({id: 13, shopping: true})
            const w = mountEditor(item)
            await flushPromises()

            expect(w.find('[data-test="addshopping-checkbox"]').exists()).toBe(false)
        })

        it('shows the Shopping tab immediately when the plan already has a shopping list', async () => {
            const item = makeMealPlan({id: 15, shopping: true})
            const w = mountEditor(item)
            await flushPromises()

            expect(w.findAll('.v-tab').some(t => t.text().includes('Shopping'))).toBe(true)
        })

        it('checking the box for an existing plan reveals the Shopping tab immediately, no save needed, no tab switch', async () => {
            const item = makeMealPlan({id: 16, shopping: false})
            const w = mountEditor(item)
            await flushPromises()

            const checkbox = w.find('[data-test="addshopping-checkbox"] input[type="checkbox"]')
            await checkbox.setValue(true)
            await flushPromises()

            expect((w.vm as any).tab).toBe('plan')
            expect(w.findAll('.v-tab').some(t => t.text().includes('Shopping'))).toBe(true)
            expect(apiMock.apiMealPlanUpdate).not.toHaveBeenCalled()
        })

        it('checking the box for a new (unsaved) plan also reveals the Shopping tab by default, without saving or switching', async () => {
            const w = mountEditor(null)
            await flushPromises()
            ;(w.vm as any).editingObj.recipe = makeMealPlan().recipe
            await flushPromises()

            const checkbox = w.find('[data-test="addshopping-checkbox"] input[type="checkbox"]')
            await checkbox.setValue(true)
            await flushPromises()

            expect((w.vm as any).tab).toBe('plan')
            expect(w.findAll('.v-tab').some(t => t.text().includes('Shopping'))).toBe(true)
            expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()
        })
    })

    // the made entry left the section's choices, so on the next try the Shopping tab listed nothing for it
    describe('after some prep entries were made and one was not', () => {
        async function failOnce() {
            // the section as it is afterwards: recipe 2 is made and no longer a choice, recipe 3 still is
            prepMade = [3]
            prepPending = {2: 4, 3: 2}
            prepCommit.mockRejectedValueOnce(Object.assign(new Error('boom'), {touched: [makeMealPlan({id: 901, recipe: makeRecipeOverview({id: 2})})]}))
            const w = mountEditor(makeMealPlan({id: 8, shopping: false}))
            await flushPromises()
            ;(w.vm as any).tab = 'shopping'
            await flushPromises()
            await (w.vm as any).ensurePlanSaved()
            await flushPromises()
            return w
        }
        const preview = (w: any) => w.findComponent('.stub-recipe-shopping-preview') as any

        it('keeps offering the made one to the Shopping tab, with its servings', async () => {
            const w = await failOnce()

            expect(preview(w).props('madeRecipeIds')).toEqual([3, 2])
            expect(preview(w).props('prepServings')[2]).toBe(4)
            w.unmount()
        })

        it('lets go of it once the list is created', async () => {
            const w = await failOnce()

            preview(w).vm.$emit('created')
            await flushPromises()

            // the staging list is gone with the list made, so the editor is asked what it would hand it
            expect((w.vm as any).madeRecipeIds).toEqual([3])
            w.unmount()
        })

        it('does not add servings to it when Prep is pressed, and lets go of it when Prep is turned off', async () => {
            const w = await failOnce()

            preview(w).vm.$emit('make', 2, true)
            expect(prepSetMake).not.toHaveBeenCalled()

            preview(w).vm.$emit('make', 2, false)
            await flushPromises()
            expect(preview(w).props('madeRecipeIds')).toEqual([3])
            w.unmount()
        })
    })

    // adding servings to a plan that is there went through: its list is rescaled with the plan, so nothing of it may be listed again
    describe('after servings were added to an existing prep plan and another entry was not made', () => {
        async function failOnce() {
            // what the section reports before the save; the save takes recipe 2 out of it, as the section does
            const planned = reactive([2])
            const made = reactive([2, 3])
            prepPlanned = planned
            prepMade = made
            prepPending = {3: 2}
            prepCommit.mockImplementationOnce(async () => {
                planned.splice(0)
                made.splice(0, 1)
                throw Object.assign(new Error('boom'), {touched: [makeMealPlan({id: 902, recipe: makeRecipeOverview({id: 2})})]})
            })
            const w = mountEditor(makeMealPlan({id: 8, shopping: false}))
            await flushPromises()
            ;(w.vm as any).tab = 'shopping'
            await flushPromises()
            await (w.vm as any).ensurePlanSaved()
            await flushPromises()
            return w
        }
        const preview = (w: any) => w.findComponent('.stub-recipe-shopping-preview') as any

        it('keeps it made and locked, so none of it goes on a list', async () => {
            const w = await failOnce()

            expect(preview(w).props('madeRecipeIds')).toEqual([3, 2])
            expect(preview(w).props('lockedRecipeIds')).toEqual([2])
            expect(preview(w).props('prepServings')[2]).toBeUndefined()
            w.unmount()
        })

        it('does not add the servings again when Prep is pressed', async () => {
            const w = await failOnce()

            preview(w).vm.$emit('make', 2, true)
            preview(w).vm.$emit('make', 2, false)
            await flushPromises()

            expect(prepSetMake).not.toHaveBeenCalled()
            expect(preview(w).props('lockedRecipeIds')).toEqual([2])
            w.unmount()
        })

        it('lets go of it once the list is created', async () => {
            const w = await failOnce()

            preview(w).vm.$emit('created')
            await flushPromises()

            expect((w.vm as any).lockedRecipeIds).toEqual([])
            expect((w.vm as any).madeRecipeIds).toEqual([3])
            w.unmount()
        })
    })

    describe('ensurePlanSaved', () => {
        // the Shopping tab went on to add its lists, leaving out what belonged to the entry that was not made
        it('returns nothing when a prep entry could not be made, keeping the ones that were', async () => {
            prepCommit.mockRejectedValue(Object.assign(new Error('boom'), {touched: [makeMealPlan({id: 901})]}))
            const w = mountEditor(makeMealPlan({id: 17, shopping: false}))
            await flushPromises()

            const result = await (w.vm as any).ensurePlanSaved()

            expect(result).toBeUndefined()
            expect(useMealPlanStore().plans.has(901)).toBe(true)
        })

        it('saves a new plan and returns the created object', async () => {
            const created = makeMealPlan({id: 18})
            ;(apiMock as any).apiMealPlanCreate = vi.fn().mockResolvedValue(created)
            const w = mountEditor(null)
            await flushPromises()
            ;(w.vm as any).editingObj.recipe = created.recipe
            ;(w.vm as any).editingObj.mealType = created.mealType

            const result = await (w.vm as any).ensurePlanSaved()

            expect((apiMock as any).apiMealPlanCreate).toHaveBeenCalled()
            expect(result?.id).toBe(18)
            expect((w.vm as any).editingObj.id).toBe(18)
        })

        // ensurePlanSaved() is only ever called right before the shopping preview commits its own entries, so
        // the save payload must carry nothing that would make the backend add a second set of shopping lines.
        it('never sends addshopping, so the backend cannot also silently auto-add', async () => {
            const created = makeMealPlan({id: 19})
            ;(apiMock as any).apiMealPlanCreate = vi.fn().mockResolvedValue(created)
            const w = mountEditor(null)
            await flushPromises()
            ;(w.vm as any).editingObj.recipe = created.recipe
            ;(w.vm as any).editingObj.mealType = created.mealType
            ;(w.vm as any).addToShopping = true

            await (w.vm as any).ensurePlanSaved()

            const sentPayload = ((apiMock as any).apiMealPlanCreate.mock.calls[0][0] as any).mealPlan
            expect(sentPayload.addshopping).toBeUndefined()
        })
    })
})

describe('MealPlanEditor reads every shopping entry of the plan', () => {
    it('holds all the entries of a plan that has more than one page of them', async () => {
        const entries = Array.from({length: 250}, (_, i) => ({id: i + 1}))
        ;(apiMock as any).apiShoppingListEntryList = vi.fn().mockImplementation(async (p: any) => ({
            count: 250, next: null, previous: null, results: entries.slice((p.page - 1) * p.pageSize, p.page * p.pageSize), timestamp: new Date(),
        }))
        const w = mountEditor(makeMealPlan({id: 20, shopping: true}))
        await flushPromises()

        ;(w.vm as any).tab = 'shopping'
        await flushPromises()

        expect((w.vm as any).shoppingEntries).toHaveLength(250)
        w.unmount()
    })
})

describe('MealPlanEditor meal type time', () => {
    const supper = {id: 3, name: 'Supper', order: 1, time: '19:30:00'} as any
    const clock = (date: Date) => [date.getHours(), date.getMinutes()]

    it.each([
        ['a new plan', null],
        ['an existing plan', makeMealPlan({id: 8, fromDate: new Date(2026, 4, 11, 14, 45), toDate: new Date(2026, 4, 12, 14, 45)})],
    ])('moves %s to the time of the meal type that is chosen', async (_name, item) => {
        const w = mountEditor(item)
        await flushPromises()

        ;(w.vm as any).editingObj.mealType = supper
        await flushPromises()

        expect((w.vm as any).mealPlanTime).toBe('19:30')
        expect(clock((w.vm as any).editingObj.fromDate)).toEqual([19, 30])
        expect(clock((w.vm as any).editingObj.toDate)).toEqual([19, 30])
        w.unmount()
    })
})

// the base draws the buttons; what they do is what the editor hands it
describe('MealPlanEditor wiring to ModelEditorBase', () => {
    beforeEach(() => {
        resetApiMock()
        prepCommit.mockReset().mockResolvedValue([])
        prepMade = []
        prepPlanned = []
        prepPending = {}
    })

    async function mounted() {
        ;(apiMock as any).apiMealPlanUpdate = vi.fn().mockImplementation(async ({mealPlan}: any) => mealPlan)
        ;(apiMock as any).apiMealPlanDestroy = vi.fn().mockResolvedValue({})
        const w = mountEditor(makeMealPlan({id: 8}))
        await flushPromises()
        useMealPlanStore().plans.set(8, makeMealPlan({id: 8}))
        useMealPlanStore().plans.set(9, makeMealPlan({id: 9}))
        return {w, base: w.findComponent(ModelEditorBase)}
    }

    it('saves when the base asks to', async () => {
        const {w, base} = await mounted()

        base.vm.$emit('save')
        await flushPromises()

        expect((apiMock as any).apiMealPlanUpdate).toHaveBeenCalledWith(expect.objectContaining({id: 8}))
        expect((apiMock as any).apiMealPlanDestroy).not.toHaveBeenCalled()
        w.unmount()
    })

    it('deletes the plan, and takes it off the calendar, when the base asks to', async () => {
        const {w, base} = await mounted()

        base.vm.$emit('delete')
        await flushPromises()

        expect((apiMock as any).apiMealPlanDestroy).toHaveBeenCalledWith({id: 8})
        expect(useMealPlanStore().plans.has(8)).toBe(false)
        expect([...useMealPlanStore().plans.keys()]).toEqual([9])
        expect(w.emitted('delete')).toHaveLength(1)
        expect((apiMock as any).apiMealPlanUpdate).not.toHaveBeenCalled()
        w.unmount()
    })

    it('tells its parent to close when the base asks to', async () => {
        const {w, base} = await mounted()

        base.vm.$emit('close')

        expect(w.emitted('close')).toHaveLength(1)
        expect(w.emitted('delete')).toBeUndefined()
        expect((apiMock as any).apiMealPlanUpdate).not.toHaveBeenCalled()
        w.unmount()
    })

    const dinner = {id: 2, name: 'Dinner', time: '18:00:00'} as any
    const lunch = {id: 3, name: 'Lunch', time: '11:15:00'} as any
    const clock = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
    const saveAndReadTimes = async (w: ReturnType<typeof mountEditor>) => {
        w.findComponent(ModelEditorBase).vm.$emit('save')
        await flushPromises()
        const sent = (apiMock as any).apiMealPlanUpdate.mock.lastCall[0].mealPlan
        return [clock(sent.fromDate), clock(sent.toDate)]
    }
    const at = (hour: number, minute: number) => new Date(2026, 10, 26, hour, minute)

    it('leaves an existing plan at its own time of day, also after switching to another plan', async () => {
        ;(apiMock as any).apiMealPlanUpdate = vi.fn().mockImplementation(async ({mealPlan}: any) => mealPlan)
        const w = mountEditor(makeMealPlan({id: 8, mealType: dinner, fromDate: at(12, 30), toDate: at(12, 30)}))
        await flushPromises()
        expect(await saveAndReadTimes(w)).toEqual(['12:30', '12:30'])

        await w.setProps({item: makeMealPlan({id: 9, mealType: lunch, fromDate: at(9, 45), toDate: at(9, 45)})})
        await flushPromises()

        expect(await saveAndReadTimes(w)).toEqual(['9:45', '9:45'])
        w.unmount()
    })

    it('moves an existing plan to the time of a meal type that is then chosen', async () => {
        ;(apiMock as any).apiMealPlanUpdate = vi.fn().mockImplementation(async ({mealPlan}: any) => mealPlan)
        const w = mountEditor(makeMealPlan({id: 8, mealType: dinner, fromDate: at(12, 30), toDate: at(12, 30)}))
        await flushPromises()

        ;(w.vm as any).$.setupState.editingObj.mealType = lunch
        await flushPromises()

        expect(await saveAndReadTimes(w)).toEqual(['11:15', '11:15'])
        w.unmount()
    })

    it('forgets the deleted plan among the planned days of its recipe', async () => {
        const plan = makeMealPlan({id: 8, recipe: makeRecipeOverview({id: 3}), fromDate: new Date(), toDate: new Date()})
        ;(apiMock as any).apiMealPlanDestroy = vi.fn().mockResolvedValue({})
        apiMock.apiMealPlanList.mockResolvedValue({results: [plan], next: null})
        const w = mountEditor(plan)
        await flushPromises()
        const store = useMealPlanStore()
        expect((await store.plannedFor([3], new Date(), new Date())).get(3)).toHaveLength(1)

        w.findComponent(ModelEditorBase).vm.$emit('delete')
        await flushPromises()

        expect((await store.plannedFor([3], new Date(), new Date())).get(3)).toHaveLength(0)
        w.unmount()
    })

    it('keeps a plan on the calendar when the server refuses to delete it', async () => {
        const {w, base} = await mounted()
        ;(apiMock as any).apiMealPlanDestroy = vi.fn().mockRejectedValue(new Error('refused'))

        base.vm.$emit('delete')
        await flushPromises()

        expect(useMealPlanStore().plans.has(8)).toBe(true)
        w.unmount()
    })
})
