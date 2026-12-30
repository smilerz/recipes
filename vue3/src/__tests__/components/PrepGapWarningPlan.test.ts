/**
 * The "Not planned: ..." line of the meal plan warning is fixed through the meal plan editor, prefilled for each sub-recipe
 * (the dish's day and meal type, the servings the prep section would use, a note for the dish). One plus walks through the
 * sub-recipes on the line, one editor after the other.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createPinia, setActivePinia} from 'pinia'
import {defineComponent} from 'vue'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeMealPlan, makeRecipeOverview} from '@/__tests__/factories'
import PrepGapWarning from '@/components/display/PrepGapWarning.vue'
import {useMealPlanStore} from '@/stores/MealPlanStore'
import {ErrorMessageType} from '@/stores/MessageStore'

const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError})}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

// stands in for the editor dialog: open through v-model, says what it was opened with, and can be saved or dismissed
const EditorStub = defineComponent({
    name: 'ModelEditDialog',
    props: ['modelValue', 'model', 'itemDefaults', 'closeAfterCreate'],
    emits: ['update:modelValue', 'create'],
    template: '<div class="editor-stub" :data-open="modelValue"></div>',
})

describe('PrepGapWarning plus on the Not planned line', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    let refresh: ReturnType<typeof vi.fn>
    let pinia: ReturnType<typeof createPinia>

    // a dish of a recipe that makes 4, planned for 2, on Sunday 12/27 at dinner
    const mealType = {id: 5, name: 'Dinner', order: 1}
    const dish = makeMealPlan({id: 10, servings: 2, recipe: makeRecipeOverview({id: 1, name: 'Mojito night', servings: 4}), fromDate: new Date(2026, 11, 27, 18), toDate: new Date(2026, 11, 27, 18), mealType} as any)
    const syrup = {id: 2, name: 'Simple syrup'}
    const cordial = {id: 3, name: 'Lime cordial'}

    beforeEach(() => {
        resetApiMock()
        addError.mockReset()
        pinia = createPinia()
        setActivePinia(pinia)
        refresh = vi.fn().mockResolvedValue(undefined)
        useMealPlanStore().refreshPrepGaps = refresh as any
        // the sub-recipes make 4 and 2 servings; the related list does not say, so the plus asks for each
        apiMock.apiRecipeRetrieve = vi.fn().mockImplementation(async ({id}: {id: number}) => ({id, name: id === 2 ? 'Simple syrup' : 'Lime cordial', servings: id === 2 ? 4 : 2}))
    })
    afterEach(() => wrapper?.unmount())

    function mountWarning(props: Record<string, unknown>) {
        const i18n = createI18n({
            legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false,
            messages: {en: {PrepNotPlanned: 'Not planned: {names}', MissingFoods: 'Missing: {names}'}},
        })
        wrapper = mount(PrepGapWarning, {
            props,
            global: {plugins: [i18n, pinia], stubs: {VMenu: {template: '<div class="menu-stub"><slot /></div>'}, ModelEditDialog: EditorStub}},
        })
        return wrapper
    }

    const unplanned = {names: ['Simple syrup', 'Lime cordial'], subs: [syrup, cordial], plan: dish}
    const editor = (w: ReturnType<typeof mount>) => w.findComponent(EditorStub)
    // what the editor does when the user saves: announces the new entry, then closes
    async function save(w: ReturnType<typeof mount>, id: number) {
        editor(w).vm.$emit('create', {id, recipe: {id}})
        editor(w).vm.$emit('update:modelValue', false)
        await flushPromises()
    }

    it('offers a plus on the Not planned line', () => {
        const w = mountWarning(unplanned)

        expect(w.find('[data-test="prep-plan"]').exists()).toBe(true)

        // one plus for the line, however many sub-recipes it names, and on that line rather than the Missing one
        wrapper!.unmount()
        const both = mountWarning({...unplanned, missing: ['Anchovy'], missingIds: [11]})
        const lines = both.findAll('[data-test="prep-gap-line"]')
        expect(lines.map(line => line.findAll('[data-test="prep-plan"]').length)).toEqual([1, 0])
    })

    it('offers nothing to press when the sub-recipes are only named', () => {
        const w = mountWarning({names: ['Simple syrup']})

        expect(w.find('[data-test="prep-plan"]').exists()).toBe(false)
    })

    it('has no plus on the Missing line', () => {
        const w = mountWarning({missing: ['Anchovy'], missingIds: [11], subs: [], plan: dish})

        expect(w.find('[data-test="prep-plan"]').exists()).toBe(false)
    })

    it('opens the meal plan editor for the first sub-recipe with the dish\'s day and meal type, the scaled servings and a note for the dish, and writes nothing itself', async () => {
        const w = mountWarning(unplanned)

        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()

        expect(editor(w).props('modelValue')).toBe(true)
        expect(editor(w).props('model')).toBe('MealPlan')
        // the dish is planned for 2 of a recipe that makes 4: half of the syrup, which makes 4
        expect(editor(w).props('itemDefaults')).toMatchObject({recipe: {id: 2, name: 'Simple syrup'}, servings: 2, fromDate: dish.fromDate, toDate: dish.fromDate, mealType, note: 'for Mojito night 12/27'})
        expect(apiMock.apiMealPlanCreate).not.toHaveBeenCalled()
    })

    it('opens the editor for the next sub-recipe once the first is saved', async () => {
        const w = mountWarning(unplanned)
        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()

        await save(w, 500)

        expect(editor(w).props('modelValue')).toBe(true)
        expect(editor(w).props('itemDefaults')).toMatchObject({recipe: {id: 3}, servings: 1})
    })

    it('asks what is not planned again after the last one is saved, so the line goes', async () => {
        const w = mountWarning(unplanned)
        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()

        await save(w, 500)
        await save(w, 501)

        expect(editor(w).exists()).toBe(false)
        expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('stops when an editor is dismissed, and asks again only if something was saved', async () => {
        const w = mountWarning(unplanned)
        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()
        await save(w, 500)

        editor(w).vm.$emit('update:modelValue', false)
        await flushPromises()

        expect(editor(w).exists()).toBe(false)
        expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('does not ask again when the first editor is dismissed without saving', async () => {
        const w = mountWarning(unplanned)
        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()

        editor(w).vm.$emit('update:modelValue', false)
        await flushPromises()

        expect(refresh).not.toHaveBeenCalled()
    })

    it('reports a sub-recipe that cannot be fetched, opens no editor and can be pressed again', async () => {
        const failure = new Error('offline')
        apiMock.apiRecipeRetrieve = vi.fn().mockRejectedValue(failure)
        const w = mountWarning(unplanned)

        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, failure)
        expect(editor(w).exists()).toBe(false)
        expect(w.get('[data-test="prep-plan"]').attributes('disabled')).toBeUndefined()
        expect(refresh).not.toHaveBeenCalled()
    })

    it('still asks again for what was saved before a later sub-recipe could not be fetched', async () => {
        const w = mountWarning(unplanned)
        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()
        apiMock.apiRecipeRetrieve = vi.fn().mockRejectedValue(new Error('offline'))

        await save(w, 500)

        expect(editor(w).exists()).toBe(false)
        expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('names a dish without a recipe by its title, and takes the sub-recipe\'s servings as they are', async () => {
        const w = mountWarning({...unplanned, plan: {...dish, recipe: undefined, title: 'Leftovers night'}})

        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()

        expect(editor(w).props('itemDefaults')).toMatchObject({note: 'for Leftovers night 12/27', servings: 4})
    })

    it.each([
        ['a sub-recipe without servings counts as one', undefined, 4, 0.5],
        ['a dish recipe without servings is not scaled by', 3, 0, 3],
        ['the amount is rounded to two places', 1, 3, 0.67],
    ])('%s', async (_name, subServings, dishRecipeServings, expected) => {
        apiMock.apiRecipeRetrieve = vi.fn().mockResolvedValue({id: 2, name: 'Simple syrup', servings: subServings})
        const w = mountWarning({...unplanned, plan: {...dish, recipe: {...dish.recipe, servings: dishRecipeServings}}})

        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()

        expect(editor(w).props('itemDefaults').servings).toBe(expected)
    })

    it('does not reach the row around it when pressed', async () => {
        const onRowClick = vi.fn()
        const w = mountWarning(unplanned)
        w.element.parentElement?.addEventListener('click', onRowClick)
        w.element.addEventListener('click', onRowClick)  // the row: the template's comment makes w.element what holds the button

        await w.find('[data-test="prep-plan"]').trigger('click')
        await flushPromises()

        expect(onRowClick).not.toHaveBeenCalled()
    })
})
