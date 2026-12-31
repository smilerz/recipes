import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {DateTime} from 'luxon'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeMealPlan, makeRecipeOverview} from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addPreparedMessage: vi.fn(), addMessage: vi.fn(), messages: [], snackbarQueue: []}),
}))

import RecipePlannedChip from '@/components/display/RecipePlannedChip.vue'
import ModelEditDialog from '@/components/dialogs/ModelEditDialog.vue'

describe('RecipePlannedChip', () => {
    let wrappers: ReturnType<typeof mount>[] = []

    beforeEach(() => {
        resetApiMock()
        addError.mockClear()
        apiMock.apiMealPlanList = vi.fn().mockResolvedValue({results: []})
        wrappers = []
    })

    afterEach(() => wrappers.forEach(w => w.unmount()))

    async function mountChip(recipe = makeRecipeOverview({id: 7, servings: 2})) {
        const pinia = createPinia()
        setActivePinia(pinia)
        const messages = {PlannedDate: 'Planned {date}', ServingsCount: '{n} serving | {n} servings', AddToPlan: 'Add to plan'}
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: messages}, missingWarn: false, fallbackWarn: false})
        const wrapper = mount(RecipePlannedChip, {
            attachTo: document.body,
            props: {recipe},
            global: {
                plugins: [pinia, i18n],
                stubs: {
                    // the menu's content renders in place, as the project's other tests do
                    VMenu: {template: '<div class="stub-v-menu"><slot /></div>'},
                    ModelEditDialog: {props: ['itemDefaults', 'modelValue'], template: '<div class="stub-edit-dialog"/>'},
                },
            },
        })
        wrappers.push(wrapper)
        await flushPromises()
        return wrapper
    }

    const entry = (id: number, date: Date, extra: Record<string, any> = {}) => makeMealPlan({id, fromDate: date, recipe: makeRecipeOverview({id: 7}), ...extra})

    it('looks for the recipe on the plan from today forward', async () => {
        await mountChip()

        expect(apiMock.apiMealPlanList).toHaveBeenCalledWith({recipe: ['7'], fromDate: DateTime.now().toISODate(), pageSize: 50})
    })

    it('shows nothing when the recipe is not on the plan', async () => {
        const wrapper = await mountChip()

        expect(wrapper.find('[data-test="recipe-planned"]').exists()).toBe(false)
    })

    it('shows the soonest planned day', async () => {
        apiMock.apiMealPlanList.mockResolvedValue({results: [entry(2, new Date(2026, 10, 27, 12)), entry(1, new Date(2026, 10, 25, 12))]})
        const wrapper = await mountChip()

        expect(wrapper.find('[data-test="recipe-planned"]').text()).toContain('Wed 11/25')
    })

    it('says how many more entries there are', async () => {
        apiMock.apiMealPlanList.mockResolvedValue({results: [entry(1, new Date(2026, 10, 25, 12)), entry(2, new Date(2026, 10, 27, 12)), entry(3, new Date(2026, 10, 28, 12))]})
        const wrapper = await mountChip()

        expect(wrapper.find('[data-test="recipe-planned"]').text()).toContain('+2')
    })

    it('lists every entry with its date, servings and note', async () => {
        apiMock.apiMealPlanList.mockResolvedValue({results: [entry(1, new Date(2026, 10, 25, 12), {servings: 8, note: 'for Pink Flag 11/27'}), entry(2, new Date(2026, 10, 27, 12), {servings: 4})]})
        const wrapper = await mountChip()

        const rows = wrapper.findAll('[data-test="recipe-planned-entry"]')
        expect(rows).toHaveLength(2)
        expect(rows[0].text()).toContain('Wed 11/25')
        expect(rows[0].text()).toContain('8')
        expect(rows[0].text()).toContain('for Pink Flag 11/27')
        expect(rows[1].text()).toContain('Fri 11/27')
    })

    it('opens a new meal plan entry for the recipe from Add to plan', async () => {
        apiMock.apiMealPlanList.mockResolvedValue({results: [entry(1, new Date(2026, 10, 25, 12))]})
        const wrapper = await mountChip()

        await wrapper.find('[data-test="recipe-planned-add"]').trigger('click')
        await flushPromises()

        const dialog = wrapper.findComponent(ModelEditDialog)
        expect(dialog.props('modelValue')).toBe(true)
        expect(dialog.props('itemDefaults')).toMatchObject({servings: 2})
        expect((dialog.props('itemDefaults') as any).recipe.id).toBe(7)
    })

    it('looks again when the recipe changes', async () => {
        const wrapper = await mountChip()
        apiMock.apiMealPlanList.mockClear()

        await wrapper.setProps({recipe: makeRecipeOverview({id: 8})})
        await flushPromises()

        expect(apiMock.apiMealPlanList).toHaveBeenCalledWith(expect.objectContaining({recipe: ['8']}))
    })

    it('reports that the plan could not be read, and shows nothing', async () => {
        const failure = new Error('offline')
        apiMock.apiMealPlanList.mockRejectedValue(failure)
        const wrapper = await mountChip()

        expect(addError).toHaveBeenCalledWith('FETCH_ERROR', failure)
        expect(wrapper.find('[data-test="recipe-planned"]').exists()).toBe(false)
    })

    it('does not ask for the plan of a recipe that has no id', async () => {
        const wrapper = await mountChip({...makeRecipeOverview(), id: undefined} as any)

        expect(apiMock.apiMealPlanList).not.toHaveBeenCalled()
        expect(wrapper.find('[data-test="recipe-planned"]').exists()).toBe(false)
    })
})
