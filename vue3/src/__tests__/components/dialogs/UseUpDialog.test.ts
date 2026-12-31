/**
 * UseUpDialog contract (D4/D5/M3/M4, DEC-2/3/8).
 *
 * Rows are per (food, unit) — the cross-unit summing bug showed "3 gallon"
 * for a gallon + 2 cups. The consumed button zeroes a row in one tap (and
 * restores on re-tap). A food goes back on the shopping list only when ALL
 * its rows end at zero (DEC-8), once.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeUserPreference} from '@/__tests__/factories'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_key: string, defaultValue: any) => ({value: defaultValue})}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

const {addMessageMock, addErrorMock, addToShoppingMock, confirmMock} = vi.hoisted(() => ({
    confirmMock: vi.fn(),
    addMessageMock: vi.fn(),
    addErrorMock: vi.fn(),
    addToShoppingMock: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addMessage: addMessageMock, addError: addErrorMock})}))
// the dialog adds back through addToShoppingIfNotListed (no duplicate for a food already on the list);
// both names are the one spy, so the add-back contract below is asserted unchanged
vi.mock('@/composables/useShoppingActions', () => ({useShoppingActions: () => ({addToShopping: addToShoppingMock, addToShoppingIfNotListed: addToShoppingMock})}))

import UseUpDialog from '@/components/dialogs/UseUpDialog.vue'
import PaginationBar from '@/components/common/PaginationBar.vue'
import {createTestRouter} from '@/__tests__/testRouter'

const GAL = {id: 7, name: 'gallon'}
const CUP = {id: 8, name: 'cup'}
const MILK = {id: 1, name: 'Milk'}
const BUTTER = {id: 2, name: 'Butter'}

function mountDialog() {
    // the period composable reads the user's settings, so the store starts with a full set
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') store.userSettings = makeUserPreference({}) as any
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {CouldNotAddToShopping: 'could not add {foods}'}}, missingWarn: false, fallbackWarn: false})
    return mount(UseUpDialog, {
        attachTo: document.body,
        global: {
            plugins: [pinia, i18n, createTestRouter()],
            stubs: {
                ModelSelect: {template: '<div class="model-select-stub" />'},
                VClosableCardTitle: {template: '<div class="title-stub" />'},
                // pulls in UserPreferenceStore/useStorage (no jsdom backing); not under test
                ClosableHelpAlert: {template: '<div class="help-alert-stub" />'},
                // the discard-edits question: each test decides the answer
                ActionConfirmDialog: {template: '<div class="confirm-stub" />', setup: () => ({open: confirmMock})},
            },
        },
    })
}

function clickSave() {
    const btn = [...document.querySelectorAll('.v-btn')]
        .find(b => b.textContent?.includes('Save')) as HTMLElement | undefined
    btn?.click()
}

async function openWith(lots: any[]) {
    serveGroups(lots)
    apiMock.apiCookLogList.mockResolvedValue({results: []})  // default: no recents (floor)
    const wrapper = mountDialog()
    void (wrapper.vm as any).open()
    await flushPromises()
    return wrapper
}

describe('UseUpDialog (food,unit) rows + consumed + DEC-8', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        addMessageMock.mockClear()
        addErrorMock.mockClear()
        addToShoppingMock.mockClear()
        confirmMock.mockReset()
        document.body.innerHTML = ''
    })

    it('UU-01: renders one row per (food, unit) — mixed units never sum', async () => {
        const wrapper = await openWith([
            {food: MILK, unit: GAL, amount: 1},
            {food: MILK, unit: CUP, amount: 2},
            {food: BUTTER, unit: null, amount: 1},
        ])
        const rows = (wrapper.vm as any).rows
        expect(rows).toHaveLength(3)
        expect(rows[0]).toMatchObject({amount: 1, original: 1})
        expect(rows[1]).toMatchObject({amount: 2, original: 2})
    })

    it('UU-02: consumed button zeroes the row; tapping again restores the original', async () => {
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 3}])
        const btn = document.querySelector('[data-test="consumed-btn"]') as HTMLElement
        expect(btn).toBeTruthy()

        btn.click()
        await flushPromises()
        let row = (document.querySelector('[data-test="useup-row"]') as HTMLElement)
        expect(row.textContent).toContain('0')

        btn.click()
        await flushPromises()
        expect((wrapper.vm as any).rows[0].amount).toBe(3)  // exact restore, not just "some text"
    })

    it('UU-06: re-declaring the unit lifts the stepper cap (1 gallon can become 16 cups)', async () => {
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 1}])
        const stepper = wrapper.findComponent({name: 'VNumberInput'})
        expect(stepper.props('max')).toBe(1)  // original unit: capped at what's in stock

        ;(wrapper.vm as any).rows[0].newUnit = CUP
        await flushPromises()
        // Vuetify normalizes an undefined :max to MAX_SAFE_INTEGER — i.e. effectively unbounded
        expect(stepper.props('max')).toBe(Number.MAX_SAFE_INTEGER)
    })

    it('UU-07: an add-back failure does not undo the committed draw-down (no retry double-decrement)', async () => {
        apiMock.apiInventoryEntryDrawDownCreate.mockResolvedValue({ok: true})
        addToShoppingMock.mockRejectedValueOnce(new Error('shopping down'))
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 2}])
        ;(wrapper.vm as any).rows[0].amount = 0
        await flushPromises()

        clickSave()
        await flushPromises()

        // the draw-down succeeded: the dialog must close and report success so a retry
        // cannot re-post the reduction; the add-back failure surfaces as its own warning
        expect(apiMock.apiInventoryEntryDrawDownCreate).toHaveBeenCalledTimes(1)
        expect(wrapper.emitted('used')).toBeTruthy()
        expect(addMessageMock).toHaveBeenCalled()
        expect(addMessageMock.mock.calls.map(c => [c[0], c[1]])).toEqual([['success', 'UsedUpN'], ['warning', 'could not add Milk']])
        expect(addErrorMock).not.toHaveBeenCalled()
    })

    it('UU-03: save posts unit-scoped items and counts unit-dirty rows as changed', async () => {
        apiMock.apiInventoryEntryDrawDownCreate.mockResolvedValue({ok: true})
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 2}])

        const rows = (wrapper.vm as any).rows
        rows[0].amount = 1
        rows[0].newUnit = CUP
        await flushPromises()

        clickSave()
        await flushPromises()

        const {items} = apiMock.apiInventoryEntryDrawDownCreate.mock.calls[0][0].drawDown
        expect(items).toEqual([{food: 1, amount: 1, unit: 7, newUnit: 8}])
    })

    it('UU-04: a food fully zeroed across ALL its rows is added to shopping exactly once', async () => {
        apiMock.apiInventoryEntryDrawDownCreate.mockResolvedValue({ok: true})
        const wrapper = await openWith([
            {food: MILK, unit: GAL, amount: 1},
            {food: MILK, unit: CUP, amount: 2},
        ])
        const rows = (wrapper.vm as any).rows
        rows[0].amount = 0
        rows[1].amount = 0
        await flushPromises()

        clickSave()
        await flushPromises()

        expect(addToShoppingMock).toHaveBeenCalledTimes(1)
        expect(addToShoppingMock.mock.calls[0][0]).toMatchObject({id: 1})
    })

    it('UU-05: a partially zeroed food (other unit still in stock) is NOT re-added to shopping', async () => {
        apiMock.apiInventoryEntryDrawDownCreate.mockResolvedValue({ok: true})
        const wrapper = await openWith([
            {food: MILK, unit: GAL, amount: 1},
            {food: MILK, unit: CUP, amount: 2},
        ])
        ;(wrapper.vm as any).rows[0].amount = 0  // gallon gone, cups remain
        await flushPromises()

        clickSave()
        await flushPromises()

        expect(addToShoppingMock).not.toHaveBeenCalled()
    })

    it('UU-08: open({foodIds}) scopes rows to that recipe (no whole-pantry, no CookLog fetch)', async () => {
        serveGroups([
            {food: MILK, unit: GAL, amount: 1},
            {food: BUTTER, unit: null, amount: 1},
        ])
        const wrapper = mountDialog()
        void (wrapper.vm as any).open({foodIds: [1], title: 'Use up: Pancakes'})
        await flushPromises()

        const rows = (wrapper.vm as any).rows
        expect(rows).toHaveLength(1)
        expect(rows[0].food.id).toBe(1)
        expect(apiMock.apiCookLogList).not.toHaveBeenCalled()
    })

    it('UU-09: default open groups recently-cooked foods under the recipe; the rest go behind the expander', async () => {
        serveGroups([
            {food: MILK, unit: GAL, amount: 1},    // used in Pancakes
            {food: BUTTER, unit: null, amount: 1}, // not cooked -> behind the expander
        ])
        apiMock.apiCookLogList.mockResolvedValue({results: [{recipe: 10, recipeName: 'Pancakes'}]})
        apiMock.apiRecipeRetrieve.mockResolvedValue({id: 10, name: 'Pancakes', steps: [{ingredients: [{food: {id: 1}}]}]})

        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        expect((wrapper.vm as any).recipeOrder).toEqual(['Pancakes'])
        expect((wrapper.vm as any).rows.find((r: any) => r.food.id === 1).recipe).toBe('Pancakes')
        expect((wrapper.vm as any).rows.find((r: any) => r.food.id === 2).recipe).toBeUndefined()
        const sections = (wrapper.vm as any).sections
        expect(sections.find((s: any) => s.header === 'Pancakes').rows.map((r: any) => r.food.id)).toEqual([1])
        expect(sections.find((s: any) => s.key === 'rest').expandable).toBe(1)  // BUTTER hidden until "show whole pantry"
    })

    it('UU-10: an empty CookLog shows the whole pantry directly (graceful floor)', async () => {
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 1}, {food: BUTTER, unit: null, amount: 1}])
        expect((wrapper.vm as any).recipeOrder).toHaveLength(0)
        const sections = (wrapper.vm as any).sections
        expect(sections).toHaveLength(1)
        expect(sections[0].key).toBe('all')
        expect(sections[0].rows).toHaveLength(2)
    })

    it('UU-11: recipe-scoped empty state is "none of this recipe\'s ingredients" not "pantry empty"', async () => {
        serveGroups([{food: MILK, unit: GAL, amount: 1}])
        const wrapper = mountDialog()
        void (wrapper.vm as any).open({foodIds: [999], title: 'Use up: X'})  // no pantry food matches
        await flushPromises()

        expect((wrapper.vm as any).rows).toHaveLength(0)
        expect((wrapper.vm as any).scoped).toBe(true)
        const state = wrapper.findComponent({name: 'StateBlock'})
        expect([state.props('state'), state.props('message')]).toEqual(['empty', 'NoRecipePantryItems'])
    })

    it('UU-13: includes an on-hand substitute for a recipe food that is not itself on hand, labeled', async () => {
        const MARGARINE = {id: 3, name: 'Margarine'}
        apiMock.apiFoodRetrieve.mockResolvedValue({id: 2, name: 'Butter', availableSubstitutes: [MARGARINE]})
        serveGroups([
            {food: MARGARINE, unit: null, amount: 1},
        ])
        const wrapper = mountDialog()
        void (wrapper.vm as any).open({foodIds: [2], title: 'Use up: Toast'})
        await flushPromises()

        expect(apiMock.apiFoodRetrieve).toHaveBeenCalledWith({id: 2})
        const call = apiMock.apiInventoryEntryGroupedList.mock.calls[0][0]
        expect(call.foodIds).toEqual(expect.arrayContaining([2, 3]))

        const rows = (wrapper.vm as any).rows
        expect(rows).toHaveLength(1)
        expect(rows[0].food.id).toBe(3)
        expect(rows[0].substituteFor).toBe('Butter')
    })

    it('UU-14: an unmocked/failed food lookup degrades to exact-match only, no crash', async () => {
        // apiFoodRetrieve is left on its default (rejecting) mock - mirrors UU-08's setup, proving
        // the substitute lookup is best-effort and never blocks the existing exact-match path.
        serveGroups([
            {food: MILK, unit: GAL, amount: 1},
            {food: BUTTER, unit: null, amount: 1},
        ])
        const wrapper = mountDialog()
        void (wrapper.vm as any).open({foodIds: [1], title: 'Use up: Pancakes'})
        await flushPromises()

        const rows = (wrapper.vm as any).rows
        expect(rows).toHaveLength(1)
        expect(rows[0].food.id).toBe(1)
    })

    // Reported live: a real household can have dozens of mutually-substitutable foods on hand at
    // once (many different rums standing in for one recipe's "aged rum") - a row per on-hand
    // substitute doesn't scale. They collapse into one row with a picker instead.
    it('the substitute picker keeps its dropdown free of a scrim, so the picker itself stays clickable while it is open', async () => {
        const RUM1 = {id: 11, name: 'Bacardi'}
        const RUM2 = {id: 12, name: 'Mount Gay'}
        apiMock.apiFoodRetrieve.mockResolvedValue({id: 10, name: 'Aged Rum', availableSubstitutes: [RUM1, RUM2]})
        serveGroups([{food: RUM1, unit: null, amount: 1}, {food: RUM2, unit: null, amount: 1}])
        const wrapper = mountDialog()
        void (wrapper.vm as any).open({foodIds: [10], title: 'Use up: Cocktail'})
        await flushPromises()

        expect((wrapper.findComponent({name: 'VAutocomplete'}).props('menuProps') as any).scrim).toBe(false)

        // opened, the dropdown really lays no scrim over the page, and a choice in it changes the row
        const picker = wrapper.findComponent({name: 'VAutocomplete'})
        await picker.find('.v-field').trigger('mousedown')
        await flushPromises()
        const menu = [...document.querySelectorAll('.v-overlay')].find(o => o.querySelector('.v-overlay__content .v-list-item'))!
        expect([...menu.querySelectorAll('.v-list-item')].map(i => i.textContent!.trim())).toEqual(['Bacardi', 'Mount Gay'])
        expect(menu.querySelector('.v-overlay__scrim')).toBeNull()

        picker.vm.$emit('update:modelValue', RUM2.id)
        await flushPromises()
        expect((wrapper.vm as any).rows[0].food.name).toBe('Mount Gay')
    })

    it('many on-hand substitutes for one recipe food collapse into a single row with a picker, not one row each', async () => {
        const RUM1 = {id: 11, name: 'Bacardi'}
        const RUM2 = {id: 12, name: 'Mount Gay'}
        const RUM3 = {id: 13, name: 'Appleton'}
        apiMock.apiFoodRetrieve.mockResolvedValue({id: 10, name: 'Aged Rum', availableSubstitutes: [RUM1, RUM2, RUM3]})
        serveGroups([
            {food: RUM1, unit: null, amount: 1},
            {food: RUM2, unit: null, amount: 1},
            {food: RUM3, unit: null, amount: 1},
        ])
        const wrapper = mountDialog()
        void (wrapper.vm as any).open({foodIds: [10], title: 'Use up: Cocktail'})
        await flushPromises()

        const rows = (wrapper.vm as any).rows
        expect(rows).toHaveLength(1)
        expect(rows[0].substituteOptions).toHaveLength(3)
        expect(rows[0].substituteFor).toBe('Aged Rum')
        // defaults to alphabetically first when the wanted food itself isn't on hand
        expect(rows[0].food.name).toBe('Appleton')

        expect(document.body.querySelector('[data-test="substitute-picker"]')).not.toBeNull()

        ;(wrapper.vm as any).selectSubstitute(rows[0], RUM2.id)
        await flushPromises()

        expect(rows[0].food.id).toBe(RUM2.id)
        expect(rows[0].amount).toBe(1)
        expect(rows[0].newUnit).toBeNull()
    })

    it('UU-12: sections put the rest behind a collapsed expander, revealed by showAll', async () => {
        serveGroups([
            {food: MILK, unit: GAL, amount: 1},    // recent
            {food: BUTTER, unit: null, amount: 1}, // rest
        ])
        apiMock.apiCookLogList.mockResolvedValue({results: [{recipe: 10, recipeName: 'Pancakes'}]})
        apiMock.apiRecipeRetrieve.mockResolvedValue({id: 10, name: 'Pancakes', steps: [{ingredients: [{food: {id: 1}}]}]})

        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        // two sections: recents (rendered) + rest (collapsed, exposing a count, no rows yet)
        let sections = (wrapper.vm as any).sections
        expect(sections).toHaveLength(2)
        expect(sections[0].rows.map((r: any) => r.food.id)).toEqual([1])
        expect(sections[1].expandable).toBe(1)
        expect(sections[1].rows).toHaveLength(0)

        ;(wrapper.vm as any).showAll = true
        await flushPromises()
        sections = (wrapper.vm as any).sections
        expect(sections[1].expandable).toBe(0)
        expect(sections[1].rows.map((r: any) => r.food.id)).toEqual([2])
    })
})

describe('UseUpDialog lookback period', () => {
    const LOT = {food: MILK, unit: GAL, amount: 1}

    function daysAgo(call: any) {
        return (Date.now() - call.createdAfter.getTime()) / (1000 * 60 * 60 * 24)
    }

    async function openPantry() {
        serveGroups([LOT])
        apiMock.apiCookLogList.mockResolvedValue({results: []})
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()
        return wrapper
    }

    async function choosePeriod(wrapper: any, days: number) {
        wrapper.findComponent({name: 'LookbackPeriodSelect'}).vm.$emit('update:modelValue', days)
        await flushPromises()
    }

    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        confirmMock.mockReset()
        document.body.innerHTML = ''
    })

    it('UP-01: asks the cook log for the last 7 days, newest first, by default', async () => {
        await openPantry()

        const call = apiMock.apiCookLogList.mock.calls[0][0]
        expect(call.ordering).toBe('-created_at')
        expect(daysAgo(call)).toBeGreaterThan(6)
        expect(daysAgo(call)).toBeLessThan(8)
    })

    it('UP-02: asks for a page of 100 so ten distinct recipes can be found', async () => {
        await openPantry()

        expect(apiMock.apiCookLogList.mock.calls[0][0].pageSize).toBe(100)
    })

    it('UP-03: looks back over the period chosen on this device', async () => {
        serveGroups([LOT])
        apiMock.apiCookLogList.mockResolvedValue({results: []})
        const wrapper = mountDialog()
        useUserPreferenceStore().deviceSettings.pantry_useUpLookbackDays = 90
        void (wrapper.vm as any).open()
        await flushPromises()

        expect(daysAgo(apiMock.apiCookLogList.mock.calls[0][0])).toBeGreaterThan(89)
    })

    it('UP-04: seeds "Recently cooked" from up to 10 distinct recipes', async () => {
        serveGroups([LOT])
        apiMock.apiCookLogList.mockResolvedValue({results: Array.from({length: 12}, (_, i) => ({recipe: i + 1, recipeName: `Recipe ${i + 1}`}))})
        apiMock.apiRecipeRetrieve.mockImplementation(async ({id}: any) => ({id, name: `Recipe ${id}`, steps: [{ingredients: [{food: {id: 1}}]}]}))
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        expect(apiMock.apiRecipeRetrieve).toHaveBeenCalledTimes(10)
        expect((wrapper.vm as any).recipeOrder).toHaveLength(1) // the one on-hand food sits under the newest recipe that used it
    })

    it('UP-05: offers the period selector on the pantry view but not on a recipe-scoped open', async () => {
        const pantry = await openPantry()
        expect(pantry.findComponent({name: 'LookbackPeriodSelect'}).exists()).toBe(true)

        document.body.innerHTML = ''
        serveGroups([LOT])
        const scoped = mountDialog()
        void (scoped.vm as any).open({foodIds: [1], title: 'Pancakes'})
        await flushPromises()
        expect(scoped.findComponent({name: 'LookbackPeriodSelect'}).exists()).toBe(false)
    })

    it('UP-06: picking another period reloads the recently cooked recipes over it and remembers it', async () => {
        const wrapper = await openPantry()

        await choosePeriod(wrapper, 30)

        expect(apiMock.apiCookLogList).toHaveBeenCalledTimes(2)
        const days = daysAgo(apiMock.apiCookLogList.mock.calls[1][0])
        expect(days).toBeGreaterThan(29)
        expect(days).toBeLessThan(31)
        expect(useUserPreferenceStore().deviceSettings.pantry_useUpLookbackDays).toBe(30)
        expect(confirmMock).not.toHaveBeenCalled() // nothing was edited, so nothing to ask
    })

    it('UP-07: asks before changing the period once a row was edited, and keeps everything when declined', async () => {
        const wrapper = await openPantry()
        ;(wrapper.vm as any).rows[0].amount = 0
        confirmMock.mockResolvedValue(false)

        await choosePeriod(wrapper, 30)

        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(apiMock.apiCookLogList).toHaveBeenCalledTimes(1)
        expect(useUserPreferenceStore().deviceSettings.pantry_useUpLookbackDays).not.toBe(30)
        expect((wrapper.vm as any).rows[0].amount).toBe(0)
    })

    it('UP-08: reloads over the new period and discards the edits when the question is confirmed', async () => {
        const wrapper = await openPantry()
        ;(wrapper.vm as any).rows[0].amount = 0
        confirmMock.mockResolvedValue(true)

        await choosePeriod(wrapper, 30)

        expect(apiMock.apiCookLogList).toHaveBeenCalledTimes(2)
        expect(useUserPreferenceStore().deviceSettings.pantry_useUpLookbackDays).toBe(30)
        expect((wrapper.vm as any).rows[0].amount).toBe(1)
    })
})


describe('UseUpDialog — visible, overridable add-to-shopping', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        addMessageMock.mockClear()
        addErrorMock.mockClear()
        addToShoppingMock.mockReset().mockResolvedValue(undefined)
        confirmMock.mockReset()
        document.body.innerHTML = ''
    })

    const chip = () => document.querySelector('[data-test="useup-shopping-chip"]') as HTMLElement | null
    const cart = () => document.querySelector('[data-test="useup-add-shopping"]') as HTMLElement | null

    it('UA-01: a row zeroed so its food goes back on the list says so, in a chip', async () => {
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 2}])
        ;(wrapper.vm as any).rows[0].amount = 0
        await flushPromises()

        expect(chip()).not.toBeNull()
        expect(chip()!.textContent).toContain('AddsToShoppingList')
    })

    it('UA-02: no chip while the row is untouched or the food still has stock in another unit', async () => {
        const wrapper = await openWith([
            {food: MILK, unit: GAL, amount: 1},
            {food: MILK, unit: CUP, amount: 2},
        ])
        expect(chip()).toBeNull()

        ;(wrapper.vm as any).rows[0].amount = 0  // gallon gone, cups remain: not re-listed (DEC-8)
        await flushPromises()

        expect(chip()).toBeNull()
    })

    it('UA-03: clicking the chip turns the add-back off, and saving then does not list the food', async () => {
        apiMock.apiInventoryEntryDrawDownCreate.mockResolvedValue({ok: true})
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 2}])
        ;(wrapper.vm as any).rows[0].amount = 0
        await flushPromises()

        chip()!.click()
        await flushPromises()
        expect(chip()!.textContent).toContain('NotAddedToList')

        clickSave()
        await flushPromises()

        expect(apiMock.apiInventoryEntryDrawDownCreate).toHaveBeenCalledTimes(1)
        expect(addToShoppingMock).not.toHaveBeenCalled()
    })

    it('UA-04: clicking the chip again turns the add-back back on', async () => {
        apiMock.apiInventoryEntryDrawDownCreate.mockResolvedValue({ok: true})
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 2}])
        ;(wrapper.vm as any).rows[0].amount = 0
        await flushPromises()

        chip()!.click()
        await flushPromises()
        chip()!.click()
        await flushPromises()
        expect(chip()!.textContent).toContain('AddsToShoppingList')

        clickSave()
        await flushPromises()

        expect(addToShoppingMock).toHaveBeenCalledTimes(1)
    })

    it('UA-05: a row\'s cart button adds that food right away, without zeroing or saving', async () => {
        addToShoppingMock.mockResolvedValueOnce(true)
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 2}])

        cart()!.click()
        await flushPromises()

        expect(addToShoppingMock).toHaveBeenCalledTimes(1)
        expect(addToShoppingMock.mock.calls[0][0]).toMatchObject({id: 1})
        expect((wrapper.vm as any).rows[0].amount).toBe(2)
        expect(apiMock.apiInventoryEntryDrawDownCreate).not.toHaveBeenCalled()
        expect(addMessageMock.mock.calls[0][0]).toBe('success')
    })

    it('UA-06: the cart button says so instead of adding a duplicate when the food is already listed', async () => {
        addToShoppingMock.mockResolvedValueOnce(false)
        await openWith([{food: MILK, unit: GAL, amount: 2}])

        cart()!.click()
        await flushPromises()

        expect(addMessageMock.mock.calls[0][0]).toBe('info')
    })
})


/**
 * What the dialog is served: the pantry as one row per (food, unit) with the whole amount, from the server's grouped endpoint, which filters by
 * `foodIds` / `excludeFoodIds` and pages. `cap` is the most rows a page can hold, whatever size the caller asked for.
 */
function serveGroups(groups: any[], cap = 200) {
    apiMock.apiInventoryEntryGroupedList.mockImplementation(async (p: any = {}) => {
        let matching = groups
        if (p.foodIds) matching = matching.filter(g => p.foodIds.includes(g.food.id))
        if (p.excludeFoodIds) matching = matching.filter(g => !p.excludeFoodIds.includes(g.food.id))
        const size = Math.min(p.pageSize ?? 50, cap)
        const page = p.page ?? 1
        return {count: matching.length, results: matching.slice((page - 1) * size, page * size)}
    })
}

const group = (food: any, unit: any, amount: number, lotCount = 1) => ({food, unit, amount, lotCount, earliestExpires: null})

describe('UseUpDialog reads whole (food, unit) groups from the server', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        addMessageMock.mockClear()
        addErrorMock.mockClear()
        confirmMock.mockReset()
        document.body.innerHTML = ''
        apiMock.apiCookLogList.mockResolvedValue({results: []})
    })

    it('a recipe asks for its foods\' groups, not for lots, and shows the whole amount of a group', async () => {
        serveGroups([group(MILK, GAL, 8, 5)])
        const wrapper = mountDialog()
        void (wrapper.vm as any).open({foodIds: [1], title: 'Use up: Pancakes'})
        await flushPromises()

        expect(apiMock.apiInventoryEntryGroupedList.mock.calls[0][0]).toMatchObject({foodIds: [1]})
        expect(apiMock.apiInventoryEntryList).not.toHaveBeenCalled()
        expect((wrapper.vm as any).rows[0]).toMatchObject({amount: 8, original: 8})
    })

    it('a recipe with more groups than one page holds still gets every one of them', async () => {
        serveGroups([group(MILK, GAL, 1), group(BUTTER, null, 1), group({id: 3, name: 'Egg'}, null, 6)], 2)
        const wrapper = mountDialog()
        void (wrapper.vm as any).open({foodIds: [1, 2, 3]})
        await flushPromises()

        expect((wrapper.vm as any).rows.map((r: any) => r.food.id)).toEqual([1, 2, 3])
        expect(apiMock.apiInventoryEntryGroupedList.mock.calls.map(c => c[0].page)).toEqual([1, 2])
    })

    it('the pantry takes the recently cooked foods in one call and pages the rest, which leaves those foods out', async () => {
        serveGroups([group(MILK, GAL, 1), group(BUTTER, null, 1)])
        apiMock.apiCookLogList.mockResolvedValue({results: [{recipe: 10, recipeName: 'Pancakes'}]})
        apiMock.apiRecipeRetrieve.mockResolvedValue({id: 10, name: 'Pancakes', steps: [{ingredients: [{food: {id: 1}}]}]})
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        const calls = apiMock.apiInventoryEntryGroupedList.mock.calls.map(c => c[0])
        expect(calls.find((c: any) => c.foodIds)).toMatchObject({foodIds: [1]})
        expect(calls.find((c: any) => c.excludeFoodIds)).toMatchObject({excludeFoodIds: [1]})
        expect((wrapper.vm as any).sections.find((s: any) => s.header === 'Pancakes').rows.map((r: any) => r.food.id)).toEqual([1])
        expect((wrapper.vm as any).sections.find((s: any) => s.key === 'rest').expandable).toBe(1)
    })

    it('with nothing cooked recently the pantry is one paged list with nothing left out', async () => {
        serveGroups([group(MILK, GAL, 1), group(BUTTER, null, 1)])
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        expect(apiMock.apiInventoryEntryGroupedList).toHaveBeenCalledTimes(1)
        expect(apiMock.apiInventoryEntryGroupedList.mock.calls[0][0].foodIds).toBeUndefined()
        expect(apiMock.apiInventoryEntryGroupedList.mock.calls[0][0].excludeFoodIds).toBeUndefined()
        expect((wrapper.vm as any).rows.map((r: any) => r.food.id)).toEqual([1, 2])
    })

    it('another page of the pantry is asked for by number, and what was changed on the page left is still counted', async () => {
        serveGroups([1, 2, 3, 4, 5].map(i => group({id: 100 + i, name: `Food ${i}`}, null, 4)), 2)
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()
        expect((wrapper.vm as any).restCount).toBe(5)
        ;(wrapper.vm as any).rows[0].amount = 1

        await (wrapper.vm as any).loadRestPage(2)
        await flushPromises()

        expect(apiMock.apiInventoryEntryGroupedList.mock.calls.at(-1)![0]).toMatchObject({page: 2})
        expect((wrapper.vm as any).sections.find((s: any) => s.key === 'all').rows.map((r: any) => r.food.id)).toEqual([103, 104])
        expect((wrapper.vm as any).changedCount).toBe(1)
    })

    it('a page visited again keeps what was typed on it', async () => {
        serveGroups([1, 2, 3].map(i => group({id: 100 + i, name: `Food ${i}`}, null, 4)), 2)
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()
        ;(wrapper.vm as any).rows[0].amount = 1
        await (wrapper.vm as any).loadRestPage(2)
        await flushPromises()
        await (wrapper.vm as any).loadRestPage(1)
        await flushPromises()

        expect((wrapper.vm as any).sections.find((s: any) => s.key === 'all').rows[0].amount).toBe(1)
    })

    it('saving a group sets the whole food in that unit to the new total, not a part of it', async () => {
        serveGroups([group(MILK, GAL, 8, 5)])
        apiMock.apiInventoryEntryDrawDownCreate.mockResolvedValue({})
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()
        ;(wrapper.vm as any).rows[0].amount = 3
        await flushPromises()
        clickSave()
        await flushPromises()

        expect(apiMock.apiInventoryEntryDrawDownCreate).toHaveBeenCalledWith({drawDown: {items: [{food: 1, amount: 3, unit: 7, newUnit: null}]}})
    })
})

describe('UseUpDialog failures and edge cases', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        addMessageMock.mockClear()
        addErrorMock.mockClear()
        addToShoppingMock.mockReset().mockResolvedValue(undefined)
        confirmMock.mockReset()
        document.body.innerHTML = ''
        apiMock.apiCookLogList.mockResolvedValue({results: []})
    })

    const shellOpen = (wrapper: any) => wrapper.findComponent({name: 'DialogShell'}).props('modelValue')
    const states = (wrapper: any) => wrapper.findAllComponents({name: 'StateBlock'}).map((s: any) => [s.props('state'), s.props('message')])
    const save = () => [...document.querySelectorAll('button')].find(b => b.textContent!.trim().startsWith('Save ('))!
    const cooked = (...recipes: string[]) => apiMock.apiCookLogList.mockResolvedValue({results: recipes.map((name, i) => ({recipe: i + 10, recipeName: name}))})

    it('UF-01: a save that fails is reported; the dialog stays open, nothing is listed or counted as used', async () => {
        const failure = new Error('down')
        apiMock.apiInventoryEntryDrawDownCreate.mockRejectedValue(failure)
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 2}])
        ;(wrapper.vm as any).rows[0].amount = 0
        await flushPromises()

        clickSave()
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([['UPDATE_ERROR', failure]])
        expect(shellOpen(wrapper)).toBe(true)
        expect(wrapper.emitted('used')).toBeUndefined()
        expect(addToShoppingMock).not.toHaveBeenCalled()
        expect(addMessageMock).not.toHaveBeenCalled()
        expect(save().classList).not.toContain('v-btn--loading')
        wrapper.unmount()
    })

    it('UF-02: a saved draw-down closes the dialog', async () => {
        apiMock.apiInventoryEntryDrawDownCreate.mockResolvedValue({})
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 2}])
        ;(wrapper.vm as any).rows[0].amount = 1
        await flushPromises()

        clickSave()
        await flushPromises()

        expect(shellOpen(wrapper)).toBe(false)
        expect(wrapper.emitted('used')).toHaveLength(1)
        wrapper.unmount()
    })

    it('UF-03: a pantry that cannot be read is reported and the spinner stops', async () => {
        const failure = new Error('down')
        apiMock.apiInventoryEntryGroupedList.mockRejectedValue(failure)
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([['FETCH_ERROR', failure]])
        expect(states(wrapper).map((s: any) => s[0])).not.toContain('loading')
        wrapper.unmount()
    })

    it('UF-04: an empty pantry says so, not that a recipe has nothing', async () => {
        const wrapper = await openWith([])

        expect(states(wrapper)).toEqual([['empty', 'NoPantryEntries']])
        wrapper.unmount()
    })

    it('UF-05: without the cook log the whole pantry is listed, with no error shown', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        apiMock.apiCookLogList.mockRejectedValue(new Error('down'))
        serveGroups([group(MILK, GAL, 1), group(BUTTER, null, 1)])
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        expect((wrapper.vm as any).rows.map((r: any) => r.food.id)).toEqual([1, 2])
        expect(addErrorMock).not.toHaveBeenCalled()
        warn.mockRestore()
        wrapper.unmount()
    })

    it('UF-06: a recently cooked recipe that cannot be read is left out, the others still group', async () => {
        cooked('Lost', 'Pancakes')
        apiMock.apiRecipeRetrieve.mockImplementation(async ({id}: any) => {
            if (id === 10) throw new Error('gone')
            return {id, name: 'Pancakes', steps: [{ingredients: [{food: {id: 1}}]}]}
        })
        serveGroups([group(MILK, GAL, 1)])
        const wrapper = mountDialog()
        void (wrapper.vm as any).open()
        await flushPromises()

        expect((wrapper.vm as any).recipeOrder).toEqual(['Pancakes'])
        expect((wrapper.vm as any).rows.map((r: any) => [r.food.id, r.recipe])).toEqual([[1, 'Pancakes']])
        expect(addErrorMock).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it('UF-07: the page control asks for the next page; a page that cannot be read is reported and the shown one stays', async () => {
        serveGroups([1, 2, 3].map(i => group({id: 100 + i, name: `Food ${i}`}, null, 4)), 2)
        const wrapper = mountDialog()
        useUserPreferenceStore().deviceSettings.general_pageSizes = {useUp: 2}
        void (wrapper.vm as any).open()
        await flushPromises()
        const failure = new Error('down')
        apiMock.apiInventoryEntryGroupedList.mockRejectedValue(failure)

        wrapper.findComponent(PaginationBar).vm.$emit('update:page', 2)
        await flushPromises()

        expect(apiMock.apiInventoryEntryGroupedList.mock.calls.at(-1)![0].page).toBe(2)
        expect(addErrorMock.mock.calls).toEqual([['FETCH_ERROR', failure]])
        expect((wrapper.vm as any).restPage).toBe(1)
        expect((wrapper.vm as any).sections[0].rows.map((r: any) => r.food.id)).toEqual([101, 102])
        wrapper.unmount()
    })

    it('UF-08: a period that cannot be loaded is reported and the spinner stops', async () => {
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 1}])
        const failure = new Error('down')
        apiMock.apiInventoryEntryGroupedList.mockRejectedValue(failure)

        wrapper.findComponent({name: 'LookbackPeriodSelect'}).vm.$emit('update:modelValue', 30)
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([['FETCH_ERROR', failure]])
        expect(states(wrapper).map((s: any) => s[0])).not.toContain('loading')
        wrapper.unmount()
    })

    it('UF-09: a cart button whose add fails reports it and shows no success', async () => {
        const failure = new Error('down')
        addToShoppingMock.mockRejectedValue(failure)
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 2}])

        ;(document.querySelector('[data-test="useup-add-shopping"]') as HTMLElement).click()
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([['UPDATE_ERROR', failure]])
        expect(addMessageMock).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    it('UF-10: a new unit alone counts as a change and can be saved', async () => {
        apiMock.apiInventoryEntryDrawDownCreate.mockResolvedValue({})
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 2}])
        expect(save().disabled).toBe(true)

        ;(wrapper.vm as any).rows[0].newUnit = CUP
        await flushPromises()

        expect([save().textContent!.trim(), save().disabled]).toEqual(['Save (1)', false])
        save().click()
        await flushPromises()
        expect(apiMock.apiInventoryEntryDrawDownCreate).toHaveBeenCalledWith({drawDown: {items: [{food: 1, amount: 2, unit: 7, newUnit: 8}]}})
        wrapper.unmount()
    })

    it('UF-11: consumed on a row with nothing in stock stays at zero and is no change', async () => {
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 0}])

        ;(document.querySelector('[data-test="consumed-btn"]') as HTMLElement).click()
        await flushPromises()

        expect((wrapper.vm as any).rows[0].amount).toBe(0)
        expect(save().textContent!.trim()).toBe('Save (0)')
        wrapper.unmount()
    })

    it('UF-12: a substitute that is not among the choices leaves the row as it is', async () => {
        apiMock.apiFoodRetrieve.mockResolvedValue({id: 10, name: 'Aged Rum', availableSubstitutes: [{id: 11}, {id: 12}]})
        serveGroups([group({id: 11, name: 'Bacardi'}, null, 1), group({id: 12, name: 'Mount Gay'}, null, 3)])
        const wrapper = mountDialog()
        void (wrapper.vm as any).open({foodIds: [10]})
        await flushPromises()

        wrapper.findComponent({name: 'VAutocomplete'}).vm.$emit('update:modelValue', 99)
        await flushPromises()

        const row = (wrapper.vm as any).rows[0]
        expect([row.food.name, row.amount, row.original]).toEqual(['Bacardi', 1, 1])
        wrapper.unmount()
    })
})

// Regression coverage (not test-first): what a new period and a new open start over
describe('UseUpDialog starting over', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        confirmMock.mockReset()
        document.body.innerHTML = ''
    })

    async function dirtied() {
        const wrapper = await openWith([{food: MILK, unit: GAL, amount: 1}])
        const vm = wrapper.vm as any
        vm.showAll = true
        vm.toggleShopping(1)
        return {wrapper, vm}
    }

    async function choose(wrapper: any, days: number) {
        wrapper.findComponent({name: 'LookbackPeriodSelect'}).vm.$emit('update:modelValue', days)
        await flushPromises()
    }

    it('forgets the expanded pantry and the switched-off foods on a new period', async () => {
        const {wrapper, vm} = await dirtied()

        await choose(wrapper, 30)

        expect([vm.showAll, vm.skipShopping.size, vm.rows.length]).toEqual([false, 0, 1])
    })

    it('forgets them on a new open', async () => {
        const {vm} = await dirtied()

        await vm.open()

        expect([vm.showAll, vm.skipShopping.size, vm.rows.length]).toEqual([false, 0, 1])
    })

    it('does nothing for the period already chosen, and asks with its own title, message and button otherwise', async () => {
        const {wrapper, vm} = await dirtied()
        vm.rows[0].amount = 0

        await choose(wrapper, 7)
        expect(confirmMock).not.toHaveBeenCalled()
        expect(vm.showAll).toBe(true)

        confirmMock.mockResolvedValue(false)
        await choose(wrapper, 30)
        expect(confirmMock.mock.calls).toEqual([[{title: 'LookBackChangeTitle', message: 'LookBackChangeMessage', confirmLabel: 'LookBackChangeConfirm'}]])
    })
})
