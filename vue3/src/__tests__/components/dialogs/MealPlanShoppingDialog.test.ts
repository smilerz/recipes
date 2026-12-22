/**
 * MealPlanShoppingDialog: pick a date or a range of dates, review what the meal plan entries in it need (one panel per entry, each the
 * ordinary per-recipe review), and add it all to the shopping list, optionally to named lists.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises} from '@vue/test-utils'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {mountPage} from '@/__tests__/pages/page-mount-helper'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
const {addPreparedMessage, addError} = vi.hoisted(() => ({addPreparedMessage: vi.fn(), addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addPreparedMessage, addError, addMessage: vi.fn()})}))

import MealPlanShoppingDialog from '@/components/dialogs/MealPlanShoppingDialog.vue'

// stands in for the per-recipe review: records what it was given and what it was asked to commit
const commits: number[] = []
const given: Record<number, any> = {}
const failing = new Set<number>()
const PreviewStub = defineComponent({
    name: 'RecipeShoppingPreview',
    props: {recipe: Object, mealPlan: Object, hostLists: Array, quiet: Boolean, externalCommit: Boolean},
    setup(props, {expose}) {
        const id = (props.mealPlan as any).id as number
        given[id] = props
        expose({loading: false, createShoppingListRecipe: async () => { commits.push(id); return !failing.has(id) }})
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
    return mountPage(MealPlanShoppingDialog, {props: {modelValue: true, startDate: new Date(2026, 11, 22), ...extra}, global: {stubs: STUBS}})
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
    addPreparedMessage.mockClear(); addError.mockClear()
    apiMock.apiMealPlanList = vi.fn().mockResolvedValue({count: 3, results: [entry(1, 'Lasagna'), entry(2, 'Soup', {shopping: true}), entry(3, null, {title: 'Leftovers'})]})
})

describe('MealPlanShoppingDialog: what it lists', () => {
    it('asks for the week from the start date, as dates (a range of seven days)', async () => {
        mountIt()
        await flushPromises()

        expect(apiMock.apiMealPlanList).toHaveBeenCalledWith(expect.objectContaining({fromDate: '2026-12-22', toDate: '2026-12-28'}))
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
