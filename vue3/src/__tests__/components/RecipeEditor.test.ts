/**
 * "Track a recipe as a pantry food" - a recipe editor control that creates (or reuses,
 * via the backend's get_or_create-by-name dedup) a linked Food. Only shown for an
 * already-saved recipe, and hidden once a food is already linked so it can't be
 * triggered twice for the same recipe.
 */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import * as vuetifyComponents from 'vuetify/components'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeRecipe, makeFood, makeStep, makeIngredient} from '@/__tests__/factories'
import {defineComponent, h} from 'vue'

vi.mock('@/openapi', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/openapi')>()
    return {
        ...actual,
        ApiApi: class {constructor() { return apiMock }},
    }
})

vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vue-i18n')>()),
    useI18n: () => ({t: (key: string) => key}),
}))

vi.mock('vue-router', () => ({
    useRouter: () => ({push: vi.fn().mockResolvedValue(undefined)}),
    // the real ModelEditorBase guards leaving the page
    onBeforeRouteLeave: vi.fn(),
    onBeforeRouteUpdate: vi.fn(),
}))

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({value: false}),
}))

vi.mock('@vueuse/core', async (importOriginal) => {
    const {ref} = await import('vue')
    return {
        ...(await importOriginal<typeof import('@vueuse/core')>()),
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

import RecipeEditor from '@/components/model_editors/RecipeEditor.vue'
import ModelEditorBase from '@/components/model_editors/ModelEditorBase.vue'
import ModelSelect from '@/components/inputs/ModelSelect.vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'

// the app's confirmation dialog, which answers with what the test sets
const confirmOpen = vi.fn()
const ConfirmStub = defineComponent({setup(_, {expose}) { expose({open: confirmOpen}); return () => h('div', {class: 'stub-confirm'}) }})

function mountEditor(item: any, extraStubs: Record<string, any> = {}, prefs?: (store: any) => void) {
    const pinia = createPinia()
    setActivePinia(pinia)
    prefs?.(useUserPreferenceStore())

    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(RecipeEditor, {
        props: {item},
        global: {
            plugins: [pinia, i18n],
            stubs: {
                ModelEditorBase: {template: '<div><slot name="toolbar" /><slot name="body"><slot /></slot></div>'},
                ModelSelect: {template: '<div class="stub-model-select"/>'},
                RecipeImageEditor: {template: '<div class="stub-recipe-image-editor"/>'},
                StepEditor: {template: '<div class="stub-step-editor"/>'},
                PropertiesEditor: {template: '<div class="stub-properties-editor"/>'},
                ClosableHelpAlert: {template: '<div class="stub-help-alert"/>'},
                ActionConfirmDialog: ConfirmStub,
                AiActionButton: {template: '<div class="stub-ai-action-button"/>'},
                NumberScalerDialog: {template: '<div class="stub-number-scaler"/>'},
                VueDraggable: {template: '<div><slot /></div>'},
                ...extraStubs,
            },
        },
    })
}

describe('RecipeEditor - track as pantry food', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('shows the Create Food control when the recipe has no linked food', async () => {
        const item = makeRecipe({id: 5, name: 'Sourdough Bread'})
        ;(apiMock as any).apiFoodList = vi.fn().mockResolvedValue({results: []})
        const w = mountEditor(item)
        ;(w.vm as any).tab = 'settings'
        await flushPromises()

        expect((apiMock as any).apiFoodList).toHaveBeenCalledWith({recipe: 5})
        expect(w.find('[data-test="create-food-button"]').exists()).toBe(true)
        expect(w.find('[data-test="linked-food-message"]').exists()).toBe(false)

        w.unmount()
    })

    it('hides the Create Food control and shows the linked food when one already exists', async () => {
        const item = makeRecipe({id: 5, name: 'Sourdough Bread'})
        const existingFood = makeFood({id: 42, name: 'Sourdough Bread', recipe: 5 as any})
        ;(apiMock as any).apiFoodList = vi.fn().mockResolvedValue({results: [existingFood]})
        const w = mountEditor(item)
        ;(w.vm as any).tab = 'settings'
        await flushPromises()

        expect(w.find('[data-test="create-food-button"]').exists()).toBe(false)
        expect(w.find('[data-test="linked-food-message"]').exists()).toBe(true)
        expect((w.vm as any).linkedFood.name).toBe('Sourdough Bread')

        w.unmount()
    })

    it('clicking Create Food calls the backend action and then hides the control', async () => {
        const item = makeRecipe({id: 5, name: 'Sourdough Bread'})
        const createdFood = makeFood({id: 42, name: 'Sourdough Bread', recipe: 5 as any})
        ;(apiMock as any).apiFoodList = vi.fn().mockResolvedValue({results: []})
        ;(apiMock as any).apiFoodCreateFromRecipeCreate = vi.fn().mockResolvedValue(createdFood)
        const w = mountEditor(item)
        ;(w.vm as any).tab = 'settings'
        await flushPromises()

        await w.find('[data-test="create-food-button"]').trigger('click')
        await flushPromises()

        expect((apiMock as any).apiFoodCreateFromRecipeCreate).toHaveBeenCalledWith({
            foodFromRecipe: {recipe: 5, name: 'Sourdough Bread'},
        })
        expect(w.find('[data-test="create-food-button"]').exists()).toBe(false)
        expect(w.find('[data-test="linked-food-message"]').exists()).toBe(true)
        expect((w.vm as any).linkedFood.name).toBe('Sourdough Bread')

        w.unmount()
    })

    it('does not show the Create Food control for a new, unsaved recipe', async () => {
        const w = mountEditor(null)
        await flushPromises()

        expect((apiMock as any).apiFoodList).not.toHaveBeenCalled()
        expect(w.find('[data-test="create-food-button"]').exists()).toBe(false)

        w.unmount()
    })
})

// The empty-steps "add first step" button called addStep(i+1), referencing `i` from a
// *different* v-for block's loop variable (the per-step row below it) - not in scope here.
// Vue templates resolve an out-of-scope identifier via `_ctx.i` (undefined), not a
// ReferenceError, so `undefined + 1` -> NaN -> addStep(NaN) -> the `index >= 0` check is
// false -> it happens to still append correctly. Characterization coverage for the fixed,
// clearer addStep() call - not a behavior change, just removing the confusing dead reference.
describe('RecipeEditor - add first step from the empty-steps state', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('adding a step to a recipe with none does not throw and adds exactly one step', async () => {
        const item = makeRecipe({id: 5, name: 'Sourdough Bread', steps: []})
        const w = mountEditor(item)
        ;(w.vm as any).tab = 'steps'
        await flushPromises()

        expect(w.find('[data-test="add-first-step-button"]').exists()).toBe(true)
        await expect(w.find('[data-test="add-first-step-button"]').trigger('click')).resolves.not.toThrow()
        await flushPromises()

        expect((w.vm as any).editingObj.steps.length).toBe(1)

        w.unmount()
    })
})

// RecipeEditor listened for a `save-and-close` event that ModelEditorBase never emits, which made Vue warn
// "Extraneous non-emits event listeners (saveAndClose)" every time the recipe editor loaded.
describe('RecipeEditor - listeners on ModelEditorBase', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('only listens for events that ModelEditorBase declares', () => {
        const w = mountEditor(makeRecipe({id: 5, name: 'Sourdough Bread'}))
        const passed = Object.keys(w.findComponent(ModelEditorBase).vm.$attrs).filter(k => /^on[A-Z]/.test(k))
        const declared = ((ModelEditorBase as any).emits as string[]).map(e => 'on' + e[0].toUpperCase() + e.slice(1))

        expect(passed.length).toBeGreaterThan(0)
        expect(passed.filter(l => !declared.includes(l))).toEqual([])
        expect(passed).toEqual(expect.arrayContaining(['onSave', 'onDelete', 'onClose']))

        w.unmount()
    })
})

// Every other tags picker in the model editors labels itself inside the field; the Keywords picker had a separate heading
// above it and kept the model's default singular "Keyword" as its own label, so the field was labelled twice, differently.
describe('RecipeEditor - Keywords picker label', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('labels the Keywords picker inside the field, with no separate heading', () => {
        const w = mountEditor(makeRecipe({id: 5, name: 'Sourdough Bread'}))
        const picker = w.findAllComponents(ModelSelect).find(c => c.vm.$attrs.model === 'Keyword')

        expect(picker).toBeTruthy()
        expect(picker!.vm.$attrs.label).toBe('Keywords')
        expect(w.findAll('label.v-label').filter(l => l.text() === 'Keywords')).toHaveLength(0)

        w.unmount()
    })
})

// A recipe cannot be for zero or fewer servings (the API refuses it), so the field must not offer it.
describe('RecipeEditor - servings', () => {
    beforeEach(() => {
        resetApiMock()
    })

    function servingsField(w: ReturnType<typeof mountEditor>) {
        return w.findAllComponents(vuetifyComponents.VNumberInput).find(c => c.props('label') === 'Servings')
    }

    it('has a minimum of one serving', () => {
        const w = mountEditor(makeRecipe({id: 5, name: 'Sourdough Bread', servings: 4}))

        expect(servingsField(w)).toBeTruthy()
        expect(servingsField(w)!.props('min')).toBe(1)

        w.unmount()
    })

    it('brings a typed zero back to one serving', async () => {
        const w = mountEditor(makeRecipe({id: 5, name: 'Sourdough Bread', servings: 4}))
        const input = servingsField(w)!.find('input')

        await input.trigger('focus')
        await input.setValue('0')
        await input.trigger('blur')
        await flushPromises()

        expect((w.vm as any).editingObj.servings).toBe(1)

        w.unmount()
    })
})

// deleting the external file of a recipe asks first, naming it, and only a yes deletes it
describe('RecipeEditor - delete the external file', () => {
    beforeEach(() => {
        resetApiMock()
        confirmOpen.mockReset()
        ;(apiMock as any).apiRecipeDeleteExternalPartialUpdate = vi.fn().mockResolvedValue(makeRecipe({id: 5, filePath: ''}))
    })

    async function mountWithFile() {
        const w = mountEditor(makeRecipe({id: 5, name: 'Scan', filePath: '/data/scan.pdf'}))
        ;(w.vm as any).tab = 'settings'
        await flushPromises()
        return w
    }
    const deleteButton = (w: Awaited<ReturnType<typeof mountWithFile>>) => w.findAll('button').find(b => b.text().includes('delete_title'))!

    it('asks about the file, and deletes it on a yes', async () => {
        confirmOpen.mockResolvedValueOnce(true)
        const w = await mountWithFile()

        await deleteButton(w).trigger('click')
        await flushPromises()

        expect(confirmOpen).toHaveBeenCalledWith(expect.objectContaining({entries: [{text: '/data/scan.pdf', subtext: 'ExternalRecipe'}], confirmColor: 'error'}))
        expect((apiMock as any).apiRecipeDeleteExternalPartialUpdate).toHaveBeenCalled()
        expect((apiMock as any).apiRecipeDeleteExternalPartialUpdate).toHaveBeenCalledWith(expect.objectContaining({id: 5}))
        // the answer replaces the recipe being edited, so the file and its button are gone
        expect((w.vm as any).editingObj.filePath).toBe('')
        expect(deleteButton(w)).toBeUndefined()
        w.unmount()
    })

    it('keeps the file when the answer is no', async () => {
        confirmOpen.mockResolvedValueOnce(false)
        const w = await mountWithFile()

        await deleteButton(w).trigger('click')
        await flushPromises()

        expect((apiMock as any).apiRecipeDeleteExternalPartialUpdate).not.toHaveBeenCalled()
        w.unmount()
    })
})

// regression coverage (written after the dialog moved onto DialogShell, not test-first): the dialog to put the steps in order
describe('RecipeEditor - the order of the steps', () => {
    // shows its content only while open, like the real dialog (which teleports it)
    const DialogStub = defineComponent({inheritAttrs: false, props: ['modelValue'], setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) }})

    beforeEach(() => {
        resetApiMock()
    })

    it('lists the steps by their name, or by their number, in a dialog with a close button', async () => {
        const w = mountEditor(makeRecipe({id: 5, name: 'Soup', steps: [{id: 1, name: 'Mix', ingredients: []}, {id: 2, name: '', ingredients: []}] as any}), {VDialog: DialogStub})
        ;(w.vm as any).dialogStepManager = true
        await flushPromises()

        const dialog = w.findAll('.dialog-stub').find(d => d.text().includes('Mix'))!
        expect(dialog.get('.chrome-bar--top, .v-card-title').text()).toContain('Steps')
        expect(dialog.text()).toContain('Step 2')

        await dialog.get('.v-card-title button').trigger('click')
        await flushPromises()
        expect(w.findAll('.dialog-stub').some(d => d.text().includes('Mix'))).toBe(false)
        w.unmount()
    })
})


// the base draws the buttons; what they do is what the editor hands it
describe('RecipeEditor wiring to ModelEditorBase', () => {
    async function mounted() {
        resetApiMock()
        ;(apiMock as any).apiFoodList = vi.fn().mockResolvedValue({results: []})
        ;(apiMock as any).apiRecipeUpdate = vi.fn().mockImplementation(async ({recipe}: any) => recipe)
        ;(apiMock as any).apiRecipeDestroy = vi.fn().mockResolvedValue({})
        const w = mountEditor(makeRecipe({id: 5, name: 'Sourdough Bread'}))
        await flushPromises()
        return {w, base: w.findComponent(ModelEditorBase)}
    }

    it('saves when the base asks to', async () => {
        const {w, base} = await mounted()

        base.vm.$emit('save')
        await flushPromises()

        expect((apiMock as any).apiRecipeUpdate).toHaveBeenCalledWith(expect.objectContaining({id: 5}))
        expect((apiMock as any).apiRecipeDestroy).not.toHaveBeenCalled()
        w.unmount()
    })

    it('deletes when the base asks to', async () => {
        const {w, base} = await mounted()

        base.vm.$emit('delete')
        await flushPromises()

        expect((apiMock as any).apiRecipeDestroy).toHaveBeenCalledWith({id: 5})
        expect(w.emitted('delete')).toHaveLength(1)
        expect((apiMock as any).apiRecipeUpdate).not.toHaveBeenCalled()
        w.unmount()
    })

    it('tells its parent to close when the base asks to', async () => {
        const {w, base} = await mounted()

        base.vm.$emit('close')

        expect(w.emitted('close')).toHaveLength(1)
        expect(w.emitted('delete')).toBeUndefined()
        expect((apiMock as any).apiRecipeUpdate).not.toHaveBeenCalled()
        w.unmount()
    })
})


describe('RecipeEditor - a space at its recipe limit', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it.each([
        ['below the limit', 4, 5, true],
        ['at the limit', 5, 5, false],
        ['with no limit', 500, 0, true],
    ])('offers the fields of a new recipe or not: %s', async (_case, recipeCount, maxRecipes, offered) => {
        const w = mountEditor(null)
        useUserPreferenceStore().activeSpace = {recipeCount, maxRecipes} as any
        await flushPromises()

        expect(w.findAll('label.v-label').some(l => l.text() === 'Name')).toBe(offered)
        w.unmount()
    })

    it('says that the limit is reached in place of the fields of a new recipe', async () => {
        // the real frame: which of its slots is drawn is what is at stake
        const w = mountEditor(null, {ModelEditorBase: false, VClosableCardTitle: true, ActionConfirmDialog: ConfirmStub, RouterLink: true})
        useUserPreferenceStore().activeSpace = {recipeCount: 5, maxRecipes: 5} as any
        await flushPromises()

        expect(w.findComponent(ModelEditorBase).find('.v-alert').text()).toContain('SpaceLimitReached')
        w.unmount()
    })
})

describe('RecipeEditor - an existing recipe in a space at its recipe limit', () => {
    it('can still be edited, with no limit warning', async () => {
        resetApiMock()
        const w = mountEditor({id: 7, name: 'Soup', steps: [], keywords: []})
        useUserPreferenceStore().activeSpace = {recipeCount: 5, maxRecipes: 5} as any
        await flushPromises()

        expect(w.findAll('label.v-label').some(l => l.text() === 'Name')).toBe(true)
        expect(w.text()).not.toContain('SpaceLimitReached')
        w.unmount()
    })
})

describe('RecipeEditor - a new recipe', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('starts internal, with one step that shows its ingredients as the user likes and one empty ingredient in the default unit', async () => {
        const cup = {id: 3, name: 'cup'}
        const w = mountEditor(null, {}, store => {
            store.userSettings = {showStepIngredients: false}
            store.defaultUnitObj = cup
        })
        await flushPromises()

        const recipe = (w.vm as any).editingObj
        expect(recipe.internal).toBe(true)
        expect(recipe.steps).toEqual([{ingredients: [{food: null, unit: cup, amount: 0}], time: 0, showIngredientsTable: false}])
        w.unmount()
    })
})

describe('RecipeEditor - working on the steps', () => {
    beforeEach(() => {
        resetApiMock()
        ;(apiMock as any).apiFoodList = vi.fn().mockResolvedValue({results: []})
    })

    const StepStub = defineComponent({name: 'StepEditor', props: ['modelValue', 'stepIndex'], emits: ['delete', 'move'], setup: () => () => h('div')})
    const DragStub = defineComponent({name: 'VueDraggable', props: ['modelValue', 'onSort'], setup: (_, {slots}) => () => h('div', slots.default?.())})
    const ScalerStub = defineComponent({name: 'NumberScalerDialog', props: ['number'], emits: ['confirm'], setup: () => () => h('div')})
    const AiStub = defineComponent({name: 'AiActionButton', emits: ['selected'], setup: () => () => h('div')})

    const recipe = () => makeRecipe({
        id: 5, name: 'Soup', servings: 4, steps: [
            {id: 1, name: 'a', instruction: 'chop\nfry', order: 0, ingredients: [{id: 11, amount: 2}]},
            {id: 2, name: 'b', instruction: 'boil', order: 1, ingredients: [{id: 12, amount: 6}]},
            {id: 3, name: 'c', instruction: 'serve', order: 2, ingredients: []},
        ] as any,
    })

    async function onSteps() {
        const w = mountEditor(recipe(), {StepEditor: StepStub, VueDraggable: DragStub, NumberScalerDialog: ScalerStub, AiActionButton: AiStub,
            VDialog: {props: ['modelValue'], template: '<div><slot /></div>'}})
        await flushPromises()
        ;(w.vm as any).tab = 'steps'
        await flushPromises()
        const steps = () => (w.vm as any).editingObj.steps as any[]
        const button = (icon: string) => w.findAll('button').find(b => b.find(icon).exists())!
        return {w, steps, button}
    }

    it('numbers the steps by their place after they are sorted', async () => {
        const {w, steps} = await onSteps()
        const list = steps()
        list.unshift(list.pop())

        w.findComponent(DragStub).props('onSort')()

        expect(steps().map(s => [s.id, s.order])).toEqual([[3, 0], [1, 1], [2, 2]])
        w.unmount()
    })

    it('deletes the step that asks to be deleted', async () => {
        const {w, steps} = await onSteps()
        // the step has content, so it is asked about first
        confirmOpen.mockReset().mockResolvedValue(true)

        w.findAllComponents(StepStub)[1].vm.$emit('delete')
        await flushPromises()

        expect(steps().map(s => s.id)).toEqual([1, 3])
        w.unmount()
    })

    it('merges all steps into one, with every instruction and ingredient', async () => {
        const {w, steps, button} = await onSteps()

        await button('.fa-minimize').trigger('click')

        expect(steps()).toHaveLength(1)
        expect(steps()[0].instruction).toBe('chop\nfry\nboil\nserve')
        expect(steps()[0].ingredients.map((i: any) => i.id)).toEqual([11, 12])
        w.unmount()
    })

    // the action of the newest message, as the snackbar shows it
    const offered = () => useMessageStore().snackbarQueue.at(-1)?.action

    it.each([['merge', '.fa-minimize'], ['split', '.fa-maximize']])('offers to undo %s all, which puts the steps back as they were', async (_, icon) => {
        const {w, steps, button} = await onSteps()
        const before = JSON.parse(JSON.stringify(steps()))

        await button(icon).trigger('click')
        expect(offered()?.label).toBe('Undo')
        offered()!.callback()

        expect(JSON.parse(JSON.stringify(steps()))).toEqual(before)
        w.unmount()
    })

    it('leaves the steps of a recipe loaded meanwhile alone when undo is picked late', async () => {
        const {w, steps, button} = await onSteps()
        await button('.fa-minimize').trigger('click')
        ;(w.vm as any).editingObj = recipe()

        offered()!.callback()

        expect(steps()).toHaveLength(3)
        w.unmount()
    })

    it('brings back an ingredient taken out of the first step after split all', async () => {
        const {w, steps, button} = await onSteps()
        await button('.fa-maximize').trigger('click')
        steps()[0].ingredients.splice(0, 1)

        offered()!.callback()

        expect(steps()[0].ingredients.map((i: any) => i.id)).toEqual([11])
        w.unmount()
    })

    it.each([['merge', '.fa-minimize'], ['split', '.fa-maximize']])('undoes what was changed in an ingredient after %s all', async (_, icon) => {
        const {w, steps, button} = await onSteps()
        Object.assign(steps()[0].ingredients[0], {note: 'fine', order: 0, food: {name: 'salt'}, unit: {name: 'g'}})
        await button(icon).trigger('click')
        const ingredient = steps()[0].ingredients[0]
        Object.assign(ingredient, {amount: 9, note: 'coarse', order: 4})
        ingredient.food.name = 'pepper'
        ingredient.unit.name = 'kg'

        offered()!.callback()

        expect(steps()[0].ingredients[0]).toMatchObject({amount: 2, note: 'fine', order: 0, food: {name: 'salt'}, unit: {name: 'g'}})
        w.unmount()
    })

    it('still undoes split all after the steps were put in another order', async () => {
        const {w, steps, button} = await onSteps()
        await button('.fa-maximize').trigger('click')
        ;(w.vm as any).editingObj.steps = [...steps()].reverse()

        offered()!.callback()

        expect(steps().map(s => s.instruction)).toEqual(['chop\nfry', 'boil', 'serve'])
        w.unmount()
    })

    it('says that nothing was undone when the recipe was loaded again meanwhile', async () => {
        const {w, button} = await onSteps()
        await button('.fa-minimize').trigger('click')
        const undo = offered()!
        ;(w.vm as any).editingObj = recipe()

        undo.callback()

        expect(useMessageStore().snackbarQueue.at(-1)?.msg.text).toBe('UndoNotPossible')
        w.unmount()
    })

    it('deletes nothing when the recipe was loaded again while the question was open', async () => {
        const {w, steps} = await onSteps()
        let answer: (confirmed: boolean) => void = () => {}
        confirmOpen.mockReset().mockReturnValue(new Promise<boolean>(resolve => answer = resolve))
        w.findAllComponents(StepStub)[1].vm.$emit('delete')
        ;(w.vm as any).editingObj = recipe()

        answer(true)
        await flushPromises()

        expect(steps().map(s => s.id)).toEqual([1, 2, 3])
        w.unmount()
    })

    it('offers no undo when split all changes nothing', async () => {
        const {w, steps, button} = await onSteps()
        steps()[0].instruction = 'chop'

        await button('.fa-maximize').trigger('click')

        expect(offered()).toBeUndefined()
        w.unmount()
    })

    it.each([
        ['a name', {name: 'a', instruction: '', ingredients: []}],
        ['an instruction', {instruction: 'boil', ingredients: []}],
        ['ingredients', {instruction: '', ingredients: [{food: {name: 'salt'}, amount: 0}]}],
    ])('asks before deleting a step with %s, and keeps it when the answer is no', async (_, content) => {
        const {w, steps} = await onSteps()
        Object.assign(steps()[1], {name: '', ...content})
        confirmOpen.mockReset().mockResolvedValue(false)

        w.findAllComponents(StepStub)[1].vm.$emit('delete')
        await flushPromises()

        expect(confirmOpen).toHaveBeenCalledTimes(1)
        expect(steps()).toHaveLength(3)
        w.unmount()
    })

    it('deletes an empty step without asking, with the blank ingredient row of a new recipe', async () => {
        const {w, steps} = await onSteps()
        Object.assign(steps()[1], {name: '', instruction: ' ', ingredients: [{food: null, unit: {name: 'cup'}, amount: 0}]})
        confirmOpen.mockReset()

        w.findAllComponents(StepStub)[1].vm.$emit('delete')
        await flushPromises()

        expect(confirmOpen).not.toHaveBeenCalled()
        expect(steps().map(s => s.id)).toEqual([1, 3])
        w.unmount()
    })

    it('splits all steps at their line breaks', async () => {
        const {w, steps, button} = await onSteps()

        await button('.fa-maximize').trigger('click')

        expect(steps().map(s => s.instruction)).toEqual(['chop', 'fry', 'boil', 'serve'])
        w.unmount()
    })

    it('scales every amount from the servings the recipe had to those asked for', async () => {
        const {w, steps} = await onSteps()
        ;(w.vm as any).tab = 'recipe'
        await flushPromises()

        w.findComponent(ScalerStub).vm.$emit('confirm', 6)

        expect(steps().map(s => s.ingredients.map((i: any) => i.amount))).toEqual([[3], [9], []])
        expect((w.vm as any).editingObj.servings).toBe(6)
        w.unmount()
    })

    it('sends the recipe to the chosen AI provider to sort and takes what comes back', async () => {
        const sorted = {...recipe(), steps: [{id: 9, name: 'sorted', ingredients: []}]}
        const sort = vi.fn().mockResolvedValue(sorted)
        ;(apiMock as any).apiAiStepSortCreate = sort
        const {w, steps} = await onSteps()

        w.findComponent(AiStub).vm.$emit('selected', 7)
        await flushPromises()

        expect(sort).toHaveBeenCalledWith({recipe: expect.objectContaining({id: 5}), provider: 7})
        expect(steps().map(s => s.id)).toEqual([9])
        w.unmount()
    })

    it('reports an AI sort that failed and leaves the steps', async () => {
        const failure = new Error('nope')
        ;(apiMock as any).apiAiStepSortCreate = vi.fn().mockRejectedValue(failure)
        const {w, steps} = await onSteps()
        const addError = vi.spyOn(useMessageStore(), 'addError').mockImplementation(() => {})

        w.findComponent(AiStub).vm.$emit('selected', 7)
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, failure)
        expect(steps().map(s => s.id)).toEqual([1, 2, 3])
        w.unmount()
    })
})

describe('RecipeEditor scaling the recipe', () => {
    beforeEach(() => {
        resetApiMock()
    })

    async function scale(amounts: number[], ...targets: any[]) {
        const item = makeRecipe({id: 5, servings: 2, steps: [makeStep({ingredients: amounts.map((amount, i) => makeIngredient({id: i + 1, amount}))})]})
        const w = mountEditor(item, {NumberScalerDialog: {name: 'NumberScalerDialog', template: '<div/>'}})
        await flushPromises()
        for (const target of targets) {
            w.findComponent({name: 'NumberScalerDialog'}).vm.$emit('confirm', target)
            await flushPromises()
        }
        const recipe = (w.vm as any).editingObj
        return {servings: recipe.servings, amounts: recipe.steps[0].ingredients.map((i: any) => i.amount)}
    }

    // the dialog's field can be emptied, or typed to zero or below, and saved
    it.each([0, -2, null, NaN])('leaves the recipe as it is when the servings asked for are %s', async (target) => {
        expect(await scale([100, 0.5], target)).toEqual({servings: 2, amounts: [100, 0.5]})
    })

    it('leaves no float noise in the amounts', async () => {
        expect(await scale([0.1, 1.1], 6)).toEqual({servings: 6, amounts: [0.3, 3.3]})
    })

    it('comes back to the same amounts after scaling down and up again', async () => {
        expect(await scale([1, 4], 3, 1, 2)).toEqual({servings: 2, amounts: [1, 4]})
    })
})

describe('RecipeEditor - a recipe that could not be read, and then can', () => {
    it('does on Retry what follows every load: it looks for the food of the recipe', async () => {
        resetApiMock()
        ;(apiMock as any).apiRecipeRetrieve = vi.fn()
            .mockRejectedValueOnce(Object.assign(new Error('http'), {response: {status: 500}}))
            .mockResolvedValueOnce(makeRecipe({id: 5, name: 'Bread'}))
        ;(apiMock as any).apiFoodList = vi.fn().mockResolvedValue({results: []})
        const Base = {name: 'ModelEditorBase', emits: ['retry'], template: '<div><button class="retry" @click="$emit(\'retry\')" /></div>'}
        const pinia = createPinia()
        setActivePinia(pinia)
        const w = mount(RecipeEditor, {
            props: {itemId: 5},
            global: {plugins: [pinia, createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})], stubs: {ModelEditorBase: Base}},
        })
        await flushPromises()

        await w.get('.retry').trigger('click')
        await flushPromises()

        expect((apiMock as any).apiFoodList).toHaveBeenCalledWith({recipe: 5})
    })
})
