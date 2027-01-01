/**
 * MealPlanShoppingDialog: pick a date or a range of dates, review what the meal plan entries in it need (one panel per entry, each the
 * ordinary per-recipe review), and add it all to the shopping list, optionally to named lists.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {computed, defineComponent, h, reactive} from 'vue'
import {flushPromises} from '@vue/test-utils'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {mountPage} from '@/__tests__/pages/page-mount-helper'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
const {addPreparedMessage, addError} = vi.hoisted(() => ({addPreparedMessage: vi.fn(), addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addPreparedMessage, addError, addMessage: vi.fn()})}))

import MealPlanShoppingDialog from '@/components/dialogs/MealPlanShoppingDialog.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

// stands in for the per-recipe review: records what it was given and what it was asked to commit
const commits: number[] = []
const given: Record<number, any> = {}
const failing = new Set<number>()
// what each review would add, by meal plan entry: reactive, like the real review's rows, so a tick written through one shows in the other view
const rowsById = reactive<Record<number, any[]>>({})
// the sub-recipes each review offers to make, by meal plan entry, and the answers it was given
const prepById = reactive<Record<number, any[]>>({})
const makes: Array<[number, number, boolean]> = []
const PreviewStub = defineComponent({
    name: 'RecipeShoppingPreview',
    props: {recipe: Object, mealPlan: Object, hostLists: Array, quiet: Boolean, externalCommit: Boolean, hideHelp: Boolean},
    setup(props, {expose}) {
        const id = (props.mealPlan as any).id as number
        given[id] = props
        expose({loading: false, rows: computed(() => rowsById[id] ?? []), prepRows: computed(() => prepById[id] ?? []), setMake: (recipeId: number, make: boolean) => { makes.push([id, recipeId, make]) }, createShoppingListRecipe: async () => { commits.push(id); return !failing.has(id) }})
        return () => h('div', {class: 'stub-preview'})
    },
})
const DateStub = defineComponent({name: 'DateInput', props: ['modelValue'], emits: ['update:modelValue'], setup() { return () => h('div', {class: 'stub-dates'}) }})
const ListStub = defineComponent({name: 'ModelSelect', props: ['modelValue', 'model'], emits: ['update:modelValue'], setup() { return () => h('div', {class: 'stub-lists'}) }})
const STUBS = {
    VDialog: {inheritAttrs: false, template: '<div><slot/></div>'},
    RecipeShoppingPreview: PreviewStub, DateInput: DateStub, ModelSelect: ListStub,
}

const entry = (id: number, name: string | null, extra: Record<string, any> = {}) => ({
    id, servings: 4, fromDate: '2026-12-22', toDate: '2026-12-22', shopping: false,
    recipe: name ? {id: id * 10, name} : null, mealType: {id: 1, name: 'Dinner'}, title: '', ...extra,
})

function mountIt(extra: Record<string, any> = {}) {
    return mountPage(MealPlanShoppingDialog, {props: {modelValue: true, ...extra}, global: {stubs: STUBS}})
}
const text = (w: ReturnType<typeof mountIt>) => w.text()
const add = async (w: ReturnType<typeof mountIt>) => {
    await w.get('[data-test="add-to-shopping"]').trigger('click')
    await flushPromises()
}

beforeEach(() => {
    resetApiMock()
    commits.length = 0
    failing.clear()
    for (const k of Object.keys(given)) delete given[Number(k)]
    for (const k of Object.keys(rowsById)) delete rowsById[Number(k)]
    for (const k of Object.keys(prepById)) delete prepById[Number(k)]
    makes.length = 0
    addPreparedMessage.mockClear(); addError.mockClear()
    apiMock.apiMealPlanList = vi.fn().mockResolvedValue({count: 3, results: [entry(1, 'Lasagna'), entry(2, 'Soup', {shopping: true}), entry(3, null, {title: 'Leftovers'})]})
})

describe('MealPlanShoppingDialog: what it lists', () => {
    it('asks for one week starting yesterday, as dates', async () => {
        vi.useFakeTimers({toFake: ['Date']})
        vi.setSystemTime(new Date(2026, 11, 30, 15, 0))
        try {
            mountIt()
            await flushPromises()

            expect(apiMock.apiMealPlanList).toHaveBeenCalledWith(expect.objectContaining({fromDate: '2026-12-29', toDate: '2027-01-04'}))
        } finally {
            vi.useRealTimers()
        }
    })

    it('shows a panel for each entry with a recipe, and none for a note', async () => {
        const w = mountIt()
        await flushPromises()

        const panels = w.findAll('[data-test="mealplan-entry"]')
        expect(panels).toHaveLength(2)
        expect(text(w)).toContain('Lasagna')
        expect(text(w)).toContain('Soup')
        expect(text(w)).not.toContain('Leftovers')
    })

    it('gives each review the entry, its recipe and the quiet, host-driven setup', async () => {
        mountIt()
        await flushPromises()

        expect(given[1].mealPlan.id).toBe(1)
        expect(given[1].recipe.id).toBe(10)
        expect(given[1].quiet).toBe(true)
        expect(given[1].externalCommit).toBe(true)
        // one review per entry with a recipe, each with its own entry and recipe
        expect(Object.keys(given)).toEqual(['1', '2'])
        expect([given[2].mealPlan.id, given[2].recipe.id, given[2].quiet, given[2].externalCommit]).toEqual([2, 20, true, true])
    })

    it('marks an entry that already has shopping and leaves it out unless switched on', async () => {
        const w = mountIt()
        await flushPromises()

        const panels = w.findAll('[data-test="mealplan-entry"]')
        expect(panels[0].find('[data-test="already-listed"]').exists()).toBe(false)
        expect(panels[1].find('[data-test="already-listed"]').exists()).toBe(true)

        await add(w)
        expect(commits).toEqual([1])
    })

    it('says so when there is nothing planned in the range, and cannot add', async () => {
        apiMock.apiMealPlanList = vi.fn().mockResolvedValue({count: 0, results: []})
        const w = mountIt()
        await flushPromises()

        expect(w.find('[data-test="no-entries"]').exists()).toBe(true)
        expect(w.get('[data-test="add-to-shopping"]').attributes('disabled')).toBeDefined()
    })

    it('reads the list again when the dates change', async () => {
        const w = mountIt()
        await flushPromises()
        apiMock.apiMealPlanList.mockClear()

        w.findComponent(DateStub).vm.$emit('update:modelValue', [new Date(2026, 11, 24), new Date(2026, 11, 25)])
        await flushPromises()

        expect(apiMock.apiMealPlanList).toHaveBeenCalledWith(expect.objectContaining({fromDate: '2026-12-24', toDate: '2026-12-25'}))
    })
})

describe('MealPlanShoppingDialog: adding', () => {
    it('adds every included entry, to the lists chosen once for all, with one message, and closes', async () => {
        const w = mountIt()
        await flushPromises()
        w.findComponent(ListStub).vm.$emit('update:modelValue', [{id: 7, name: 'Party'}])
        await flushPromises()

        await w.findAll('[data-test="entry-include"] input')[1].setValue(true)
        await add(w)

        expect(commits).toEqual([1, 2])
        expect(given[1].hostLists).toEqual([{id: 7, name: 'Party'}])
        expect(addPreparedMessage).toHaveBeenCalledTimes(1)
        expect(w.emitted('update:modelValue')?.at(-1)).toEqual([false])
    })

    it('leaves out an entry that was switched off', async () => {
        const w = mountIt()
        await flushPromises()

        await w.findAll('[data-test="entry-include"] input')[0].setValue(false)

        expect(w.get('[data-test="add-to-shopping"]').attributes('disabled')).toBeDefined()
    })

    it('stays open when one fails, remembers what was added, and does not add it twice on a retry', async () => {
        apiMock.apiMealPlanList = vi.fn().mockResolvedValue({count: 2, results: [entry(1, 'Lasagna'), entry(2, 'Soup')]})
        failing.add(2)
        const w = mountIt()
        await flushPromises()

        await add(w)
        expect(commits).toEqual([1, 2])
        expect(w.emitted('update:modelValue')?.at(-1)).not.toEqual([false])
        expect(addPreparedMessage).not.toHaveBeenCalled()

        failing.clear()
        await add(w)
        expect(commits).toEqual([1, 2, 2])
    })
})

describe('MealPlanShoppingDialog: the merged view', () => {
    const flour = {id: 1, name: 'flour'}
    const sugar = {id: 2, name: 'sugar'}
    const cup = {id: 10, name: 'cup'}
    const row = (food: any, unit: any, amount: number, source: string, checked = true) => ({entry: {food, unit, checked}, amount, source})

    beforeEach(() => {
        rowsById[1] = [row(flour, cup, 1, 'Lasagna'), row(sugar, cup, 2, 'Lasagna')]
        rowsById[2] = [row(flour, cup, 2, 'Soup')]
    })
    const lines = (w: ReturnType<typeof mountIt>) => w.findAll('[data-test="merged-line"]')
    const openPrep = async (w: ReturnType<typeof mountIt>) => {
        await w.get('[data-test="view-prep"]').trigger('click')
        await flushPromises()
    }
    const withSoup = () => {
        apiMock.apiMealPlanList = vi.fn().mockResolvedValue({count: 2, results: [entry(1, 'Lasagna'), entry(2, 'Soup')]})
    }

    it('writes the amount, the unit and the food apart on a merged line', async () => {
        withSoup()
        const w = mountIt()
        await flushPromises()

        expect(lines(w)[0].find('.v-list-item-title').text()).toMatch(/^3 cup flour/)
    })

    it('titles an entry by its recipe and puts the day, meal and servings in the subtitle', async () => {
        withSoup()
        const w = mountIt()
        await flushPromises()

        const title = w.find('[data-test="mealplan-entry"] [data-test="entry-title"]')
        expect(title.text()).toBe('Lasagna')
        const meta = w.find('[data-test="mealplan-entry"] [data-test="entry-meta"]').text()
        expect(meta).toContain('Dinner')
        expect(meta).toContain('4')
        expect(meta).not.toContain('Lasagna')

        // every entry by its own recipe, meal and servings (the date before them is the reader's locale's)
        apiMock.apiMealPlanList = vi.fn().mockResolvedValue({count: 2, results: [entry(5, 'Curry', {servings: 2, mealType: {id: 2, name: 'Lunch'}}), entry(6, 'Stew', {servings: 6})]})
        const two = mountIt()
        await flushPromises()
        const panels = two.findAll('[data-test="mealplan-entry"]')
        expect(panels.map(p => p.find('[data-test="entry-title"]').text())).toEqual(['Curry', 'Stew'])
        const metas = panels.map(p => p.find('[data-test="entry-meta"]').text().split(' · ').slice(1))
        expect(metas).toEqual([['Lunch', 'Servings: 2'], ['Dinner', 'Servings: 6']])
    })

    it('keeps the help boxes out of the by-recipe reviews', async () => {
        withSoup()
        const w = mountIt()
        await flushPromises()

        expect(given[1].hideHelp).toBe(true)
        expect(given[2].hideHelp).toBe(true)
        // nor does the dialog draw a help button of its own around them
        expect(w.findAll('[data-test="by-recipe"] [data-test="prep-help"]')).toHaveLength(0)
    })

    it('lists each sub-recipe once on the Prep tab, with the recipes it is for', async () => {
        prepById[1] = [{recipe: {id: 90, name: 'Simple syrup'}, kind: 'food', on: false, locked: false}]
        prepById[2] = [{recipe: {id: 90, name: 'Simple syrup'}, kind: 'food', on: false, locked: false}, {recipe: {id: 91, name: 'Pesto'}, kind: 'embedded', on: false, locked: false}]
        withSoup()
        const w = mountIt()
        await flushPromises()
        await openPrep(w)

        const prep = w.findAll('[data-test="prep-line"]')
        expect(prep).toHaveLength(2)
        expect(prep[0].text()).toContain('Simple syrup')
        expect(prep[0].text()).toContain('Lasagna')
        expect(prep[0].text()).toContain('Soup')
        expect(prep[1].text()).toContain('Pesto')
        expect(prep[1].text()).not.toContain('Lasagna')
    })

    it('marks a sub-recipe whose food is in the pantry or already on the shopping list', async () => {
        prepById[1] = [
            {recipe: {id: 90, name: 'Simple syrup'}, kind: 'food', on: false, locked: false, food: {id: 5, inInventory: 'True', shopping: 'False'}},
            {recipe: {id: 91, name: 'Pesto'}, kind: 'food', on: false, locked: false, food: {id: 6, inInventory: 'False', shopping: 'True'}},
            {recipe: {id: 92, name: 'Stock'}, kind: 'embedded', on: false, locked: false},
        ]
        withSoup()
        const w = mountIt()
        await flushPromises()
        await openPrep(w)

        const prep = w.findAll('[data-test="prep-line"]')
        expect(prep[0].find('[data-test="cue-pantry"]').exists()).toBe(true)
        expect(prep[0].find('[data-test="cue-listed"]').exists()).toBe(false)
        expect(prep[1].find('[data-test="cue-listed"]').exists()).toBe(true)
        expect(prep[2].find('[data-test="cue-pantry"]').exists()).toBe(false)
    })

    it('keeps the sub-recipes on their own Prep tab, out of the food and recipe views', async () => {
        prepById[1] = [{recipe: {id: 90, name: 'Simple syrup'}, kind: 'embedded', on: false, locked: false}]
        withSoup()
        const w = mountIt()
        await flushPromises()
        expect(w.find('[data-test="prep-line"]').exists()).toBe(false)

        await w.get('[data-test="view-recipes"]').trigger('click')
        await flushPromises()
        expect(w.find('[data-test="prep-line"]').exists()).toBe(false)

        await openPrep(w)
        expect(w.find('[data-test="prep-line"]').exists()).toBe(true)
        expect(w.find('[data-test="merged-line"]').exists()).toBe(false)
    })

    it('answers the make question for every entry that offers the sub-recipe', async () => {
        prepById[1] = [{recipe: {id: 90, name: 'Simple syrup'}, kind: 'food', on: false, locked: false}]
        prepById[2] = [{recipe: {id: 90, name: 'Simple syrup'}, kind: 'food', on: false, locked: false}]
        withSoup()
        const w = mountIt()
        await flushPromises()
        await openPrep(w)

        await w.get('[data-test="prep-line"] button').trigger('click')
        expect(makes).toEqual([[1, 90, true], [2, 90, true]])
    })

    it('has the Prep tab disabled when no dish has a sub-recipe', async () => {
        withSoup()
        const w = mountIt()
        await flushPromises()

        expect(w.get('[data-test="view-prep"]').attributes('disabled')).toBeDefined()
    })

    it('marks a merged food that is in the pantry or already on the shopping list', async () => {
        rowsById[1] = [row({...flour, inInventory: 'True', shopping: 'False'}, cup, 1, 'Lasagna'), row({...sugar, inInventory: 'False', shopping: 'True'}, cup, 2, 'Lasagna')]
        rowsById[2] = []
        withSoup()
        const w = mountIt()
        await flushPromises()

        expect(lines(w)[0].find('[data-test="cue-pantry"]').exists()).toBe(true)
        expect(lines(w)[0].find('[data-test="cue-listed"]').exists()).toBe(false)
        expect(lines(w)[1].find('[data-test="cue-listed"]').exists()).toBe(true)
        expect(lines(w)[1].find('[data-test="cue-pantry"]').exists()).toBe(false)
    })

    it('opens on the merged list: one line per food and unit across the entries, with how much and which recipes', async () => {
        withSoup()
        const w = mountIt()
        await flushPromises()

        expect(lines(w)).toHaveLength(2)
        expect(lines(w)[0].text()).toContain('flour')
        expect(lines(w)[0].text()).toContain('3')
        expect(lines(w)[0].text()).toContain('Lasagna')
        expect(lines(w)[0].text()).toContain('Soup')
        expect(lines(w)[1].text()).toContain('sugar')
    })

    it('leaves out the rows of an entry that is not going on the list', async () => {
        const w = mountIt() // Soup already has shopping, so it starts out left off
        await flushPromises()

        expect(lines(w)[0].text()).toContain('1')
        expect(lines(w)[0].text()).not.toContain('Soup')
    })

    it('ticks and clears every row behind a line, which the by-recipe view shows too', async () => {
        withSoup()
        const w = mountIt()
        await flushPromises()

        await lines(w)[0].get('[data-test="merged-include"] input').setValue(false)

        expect(rowsById[1][0].entry.checked).toBe(false)
        expect(rowsById[2][0].entry.checked).toBe(false)
        expect(rowsById[1][1].entry.checked).toBe(true)
    })

    it('shows the by-recipe panels instead when asked, and the by-food list again after', async () => {
        const w = mountIt()
        await flushPromises()
        expect(w.get('[data-test="by-recipe"]').attributes('style') ?? '').toContain('display: none')

        await w.get('[data-test="view-recipes"]').trigger('click')
        expect(w.get('[data-test="by-recipe"]').attributes('style') ?? '').not.toContain('display: none')
        expect(lines(w)).toHaveLength(0)

        await w.get('[data-test="view-food"]').trigger('click')
        expect(w.get('[data-test="by-recipe"]').attributes('style') ?? '').toContain('display: none')
        expect(lines(w).length).toBeGreaterThan(0)
    })
})

describe('MealPlanShoppingDialog: loading the list', () => {
    const deferred = () => {
        let resolve: (v: any) => void = () => {}, reject: (e: unknown) => void = () => {}
        const promise = new Promise<any>((res, rej) => { resolve = res; reject = rej })
        return {promise, resolve, reject}
    }
    const page = (...results: any[]) => ({count: results.length, results})
    const loading = (w: ReturnType<typeof mountIt>) => w.findComponent({name: 'DialogShell'}).props('loading')
    const pickDates = async (w: ReturnType<typeof mountIt>, ...dates: Date[]) => {
        w.findComponent(DateStub).vm.$emit('update:modelValue', dates)
        await flushPromises()
    }
    const titles = (w: ReturnType<typeof mountIt>) => w.findAll('[data-test="entry-title"]').map(t => t.text())

    it('keeps the answer for the dates chosen last, when an earlier one comes back after it', async () => {
        const slow = deferred()
        apiMock.apiMealPlanList = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValue(page(entry(2, 'Soup')))
        const w = mountIt()
        await flushPromises()
        await pickDates(w, new Date(2026, 11, 24))
        expect(titles(w)).toEqual(['Soup'])

        slow.resolve(page(entry(1, 'Lasagna')))
        await flushPromises()

        expect(titles(w)).toEqual(['Soup'])
    })

    it('does not report an earlier failure, nor stop waiting, while the later answer is on its way', async () => {
        const first = deferred(), second = deferred()
        apiMock.apiMealPlanList = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
        const w = mountIt()
        await flushPromises()
        await pickDates(w, new Date(2026, 11, 24))

        first.reject(new Error('stale'))
        await flushPromises()
        expect(addError).not.toHaveBeenCalled()
        expect(loading(w)).toBe(true)

        second.resolve(page(entry(2, 'Soup')))
        await flushPromises()
        expect(loading(w)).toBe(false)
        expect(titles(w)).toEqual(['Soup'])
    })

    it('reports a list that could not be read, stops waiting and cannot add', async () => {
        const failure = new Error('nope')
        apiMock.apiMealPlanList = vi.fn().mockRejectedValue(failure)
        const w = mountIt()
        await flushPromises()

        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        expect(loading(w)).toBe(false)
        expect(titles(w)).toEqual([])
        expect(w.get('[data-test="add-to-shopping"]').attributes('disabled')).toBeDefined()
    })

    it('reads every page of the list, not only the first', async () => {
        const all = Array.from({length: 250}, (_, i) => entry(i + 1, `Dish ${i + 1}`))
        apiMock.apiMealPlanList = vi.fn().mockImplementation(async (p: any) => ({count: all.length, results: all.slice((p.page - 1) * p.pageSize, p.page * p.pageSize)}))
        const w = mountIt()
        await flushPromises()

        expect(titles(w)).toHaveLength(250)
        expect(titles(w).at(-1)).toBe('Dish 250')
    })

    it('empties the list, without asking the server, when the dates are cleared', async () => {
        const w = mountIt()
        await flushPromises()
        apiMock.apiMealPlanList.mockClear()

        await pickDates(w)

        expect(titles(w)).toEqual([])
        expect(w.find('[data-test="no-entries"]').exists()).toBe(true)
        expect(apiMock.apiMealPlanList).not.toHaveBeenCalled()
    })

    it('stops waiting when the dates are cleared while a list is still on its way', async () => {
        const late = deferred()
        apiMock.apiMealPlanList = vi.fn().mockReturnValue(late.promise)
        const w = mountIt()
        await flushPromises()
        expect(loading(w)).toBe(true)

        await pickDates(w)
        expect(loading(w)).toBe(false)

        late.resolve(page(entry(2, 'Soup')))
        await flushPromises()
        expect(titles(w)).toEqual([])
        expect(loading(w)).toBe(false)
    })

    it('hands the reviews an empty set of lists when none was chosen', async () => {
        mountIt()
        await flushPromises()

        expect([given[1].hostLists, given[2].hostLists]).toEqual([[], []])
    })
})

describe('MealPlanShoppingDialog when the meal plan cannot be read', () => {
    it('does not claim nothing is planned, and Retry reads it again', async () => {
        const answer = apiMock.apiMealPlanList
        apiMock.apiMealPlanList = vi.fn().mockRejectedValue(new Error('offline'))
        const w = mountIt()
        await flushPromises()

        expect(w.find('[data-test="no-entries"]').exists()).toBe(false)
        expect(w.find('.state-block--error').exists()).toBe(true)

        apiMock.apiMealPlanList = answer
        await w.get('[data-test="error-state-retry"]').trigger('click')
        await flushPromises()

        expect(w.find('.state-block--error').exists()).toBe(false)
        expect(w.findAll('[data-test="entry-title"]').map(t => t.text())).toEqual(['Lasagna', 'Soup'])
    })
})
