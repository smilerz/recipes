/**
 * Regression coverage for IngredientContextMenu.
 *
 * Smoke + a11y: mounts with an ingredient prop, and the activator
 * v-btn has the i18n-translated aria-label per MEMORY's a11y fix
 * (M-UX-2 replaced a hardcoded English "Ingredient actions" string;
 * the user-facing label has since been renamed to "Ingredient menu",
 * but the underlying a11y guarantee — translated, not hardcoded — is
 * the same property the test enforces).
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'
import {ref} from 'vue'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeUserPreference} from '@/__tests__/factories'

vi.mock('vue-router', async (imp) => ({...(await imp<any>()), useRoute: () => ({query: {}})}))
vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_k: string, d: any) => ref(d)}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

const {addToShopping, removeFromShopping, checkShoppingStatus, manageInventory, addError, addPreparedMessage} = vi.hoisted(() => ({
    addToShopping: vi.fn(), removeFromShopping: vi.fn(), checkShoppingStatus: vi.fn(), manageInventory: vi.fn(), addError: vi.fn(), addPreparedMessage: vi.fn(),
}))
vi.mock('@/composables/useShoppingActions', () => ({useShoppingActions: () => ({addToShopping, removeFromShopping, checkShoppingStatus})}))
vi.mock('@/composables/useInventoryActions', () => ({useInventoryActions: () => ({manageInventory})}))
vi.mock('@/stores/MessageStore.ts', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError, addPreparedMessage})}))

import IngredientContextMenu from '@/components/inputs/IngredientContextMenu.vue'

const INGREDIENT: any = {
    id: 1,
    amount: 1,
    food: {id: 1, name: 'Butter', onhand: false, onhandUsers: [], substitute: [], substituteChildren: false, substituteSiblings: false, ignoreShopping: false},
    unit: {id: 1, name: 'tbsp'},
    note: '',
    no_amount: false,
    order: 0,
    original_text: 'Butter',
    always_use_plural_unit: false,
    always_use_plural_food: false,
}

function mountMenu(ingredient: any = INGREDIENT) {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference() as any
            store.activeSpace = {id: 1} as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({
        legacy: false, locale: 'en',
        messages: {en: {IngredientMenu: 'Ingredient menu'}},
        missingWarn: false, fallbackWarn: false,
    })
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            {path: '/', component: {template: '<div/>'}},
            {path: '/model/:model/:id', name: 'ModelEditPage', component: {template: '<div/>'}},
            {path: '/pantry', name: 'PantryPage', component: {template: '<div/>'}},
        ],
    })
    return mount(IngredientContextMenu, {
        props: {ingredient, ingredientFactor: 1},
        global: {
            plugins: [pinia, i18n, router],
            stubs: {
                ActionConfirmDialog: {template: '<div class="stub-action-confirm"/>'},
                InventoryQuickAddDialog: {template: '<div class="stub-inventory-quickadd"/>'},
                NumberScalerDialog: {template: '<div class="stub-scaler"/>'},
            },
        },
    })
}

describe('IngredientContextMenu', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('activator button has the translated aria-label (regression for M-UX-2)', () => {
        const w = mountMenu()
        const btn = w.find('.v-btn')
        expect(btn.exists()).toBe(true)
        expect(btn.attributes('aria-label')).toBe('Ingredient menu')
    })

    it('ticks the Pantry row and offers View in pantry when the food is already on hand', async () => {
        const w = mountMenu({...INGREDIENT, food: {...INGREDIENT.food, foodOnhand: true}})

        ;(w.vm as any).menuOpen = true
        await w.vm.$nextTick()

        const pantryRow = [...document.body.querySelectorAll('.v-list-item')].find(row => row.textContent?.trim() === 'Pantry')!
        expect(pantryRow.querySelector('.fa-check')).not.toBeNull()
        expect(document.body.textContent).toContain('ViewInPantry')
    })

    // E-12: changing recipe_contextMenuColor via the display-settings drawer
    // must re-evaluate the computed triggerColor on open menus. Originally the
    // computed read the setting via a fresh `useUserPreferenceStore()` call
    // inside the computed body, which did not register as a dependency, so
    // picking a new HighlightWhen option left the button uncolored.
    // Inline style instead of :color prop so the color survives Vuetify's
    // CSS-utility tree-shaking. The :color prop emits class="text-success",
    // but `vite-plugin-vuetify` only ships the `.text-success` rule when the
    // color is statically referenced — and triggerColor is dynamic. Inline
    // style hits the highest cascade specificity and always paints.
    it('activator inline-style color reacts to deviceSettings.recipe_contextMenuColor', async () => {
        const onhandFood = {...INGREDIENT.food, foodOnhand: true}
        const w = mountMenu({...INGREDIENT, food: onhandFood})
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        store.deviceSettings.recipe_contextMenuColor = 'never'
        await w.vm.$nextTick()
        expect(w.find('.v-btn').attributes('style') ?? '').not.toContain('--v-theme-success')
        store.deviceSettings.recipe_contextMenuColor = 'onhand'
        await w.vm.$nextTick()
        expect(w.find('.v-btn').attributes('style') ?? '').toContain('--v-theme-success')
    })

    // Tri-state: mode='onhand' is the only tri-state branch.
    // substituteOnhand (and no food onhand) → warning.
    it('activator is warning when substitute is onhand but food itself is not', async () => {
        const food = {...INGREDIENT.food, foodOnhand: false, inInventory: 'False', substituteOnhand: true}
        const w = mountMenu({...INGREDIENT, food})
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        store.deviceSettings.recipe_contextMenuColor = 'onhand'
        await w.vm.$nextTick()
        const style = w.find('.v-btn').attributes('style') ?? ''
        expect(style).toContain('--v-theme-warning')
        expect(style).not.toContain('--v-theme-success')
    })

    it('activator has no inline color when neither food nor substitute is onhand (mode=onhand)', async () => {
        const food = {...INGREDIENT.food, foodOnhand: false, inInventory: 'False', substituteOnhand: false}
        const w = mountMenu({...INGREDIENT, food})
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        store.deviceSettings.recipe_contextMenuColor = 'onhand'
        await w.vm.$nextTick()
        const style = w.find('.v-btn').attributes('style') ?? ''
        expect(style).not.toContain('--v-theme-success')
        expect(style).not.toContain('--v-theme-warning')
    })

    // hasSubstitutes now derives from availableSubstitutes (onhand subset),
    // NOT from the raw substitute M2M or sibling/children flags. A non-empty
    // substitute list with an empty availableSubstitutes should yield false.
    it('hasSubstitutes is false when availableSubstitutes is empty even if substitute M2M populated', () => {
        const food = {
            ...INGREDIENT.food,
            substitute: [{id: 2, name: 'Margarine'}],
            availableSubstitutes: [],
            substituteChildren: true,
            substituteSiblings: true,
        }
        const w = mountMenu({...INGREDIENT, food})
        expect((w.vm as any).hasSubstitutes).toBe(false)
    })

    it('hasSubstitutes is true when availableSubstitutes has entries', () => {
        const food = {
            ...INGREDIENT.food,
            substitute: [],
            availableSubstitutes: [{id: 2, name: 'Margarine'}],
        }
        const w = mountMenu({...INGREDIENT, food})
        expect((w.vm as any).hasSubstitutes).toBe(true)
    })

    // Anti-pattern fix: the menu must NOT mutate props.ingredient.food in place;
    // it emits update:foodStatus so the owner (IngredientsTable) applies the change.
    it('toggleIgnoreShopping emits update:foodStatus and does not mutate the prop food', async () => {
        (apiMock as any).apiFoodPartialUpdate = vi.fn().mockResolvedValue({})
        const food = {...INGREDIENT.food, ignoreShopping: false}
        const w = mountMenu({...INGREDIENT, food})

        await (w.vm as any).toggleIgnoreShopping()

        const events = w.emitted('update:foodStatus')
        expect(events).toBeTruthy()
        expect(events![0][0]).toEqual({ignoreShopping: true})
        // the prop object must be left untouched — the parent owns the update
        expect(food.ignoreShopping).toBe(false)
    })

    // "View in pantry" (FR-I1 / phase-5): a NEW nav item that opens the pantry
    // filtered to this food, shown only when the food is actually in the pantry.
    it('viewInPantry routes to the pantry filtered by the food when the food is on hand', () => {
        const w = mountMenu({...INGREDIENT, food: {...INGREDIENT.food, inInventory: 'True'}})
        expect((w.vm as any).viewInPantry).toEqual({name: 'PantryPage', query: {food_id: 1}})
    })

    it('viewInPantry is null (item hidden) when the food is not in the pantry', () => {
        const w = mountMenu({...INGREDIENT, food: {...INGREDIENT.food, inInventory: 'False', foodOnhand: false}})
        expect((w.vm as any).viewInPantry).toBeNull()
    })

    // Substitutes submenu must NOT fetch /api/food/{id}/substitutes/ — the
    // onhand subset is already on food.availableSubstitutes.
    it('toggleSubstitutes uses food.availableSubstitutes without any fetch call', async () => {
        const available = [{id: 7, name: 'Olive Oil'}, {id: 8, name: 'Canola Oil'}]
        const food = {...INGREDIENT.food, availableSubstitutes: available}
        const substitutesRequest = (apiMock as any).apiFoodSubstitutesRetrieve = vi.fn().mockResolvedValue([])
        const fetchSpy = vi.spyOn(globalThis as any, 'fetch').mockResolvedValue({ok: true, json: async () => []} as any)
        const w = mountMenu({...INGREDIENT, food})
        await (w.vm as any).toggleSubstitutes()
        await flushPromises()
        expect(fetchSpy).not.toHaveBeenCalled()
        expect((w.vm as any).allSubstitutes).toEqual(available)
        expect(substitutesRequest).not.toHaveBeenCalled()
        fetchSpy.mockRestore()
    })

    it('substitutes start collapsed on menu open when recipe_substitutesExpandedByDefault is off', async () => {
        const available = [{id: 7, name: 'Olive Oil'}]
        const food = {...INGREDIENT.food, availableSubstitutes: available}
        const w = mountMenu({...INGREDIENT, food})
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        store.deviceSettings.recipe_substitutesExpandedByDefault = false

        ;(w.vm as any).menuOpen = true
        await w.vm.$nextTick()

        expect((w.vm as any).substitutesExpanded).toBe(false)
        expect((w.vm as any).allSubstitutes).toEqual([])
    })

    it('substitutes start pre-expanded on menu open when recipe_substitutesExpandedByDefault is on', async () => {
        const available = [{id: 7, name: 'Olive Oil'}]
        const food = {...INGREDIENT.food, availableSubstitutes: available}
        const w = mountMenu({...INGREDIENT, food})
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        store.deviceSettings.recipe_substitutesExpandedByDefault = true

        ;(w.vm as any).menuOpen = true
        await w.vm.$nextTick()

        expect((w.vm as any).substitutesExpanded).toBe(true)
        expect((w.vm as any).allSubstitutes).toEqual(available)
    })
})

describe('IngredientContextMenu menu rows', () => {
    let mounted: ReturnType<typeof mountMenu>[] = []
    const UNIT = {id: 2, name: 'cup'}

    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        ;[addToShopping, removeFromShopping, checkShoppingStatus, manageInventory].forEach(f => f.mockReset().mockResolvedValue(true))
        addError.mockReset()
        addPreparedMessage.mockReset()
        ;(apiMock as any).apiFoodPartialUpdate = vi.fn().mockResolvedValue({})
    })
    afterEach(() => {
        mounted.forEach(w => w.unmount())
        mounted = []
        document.body.innerHTML = ''
    })

    async function open(food: Record<string, unknown> = {}, factor = 2) {
        document.body.innerHTML = ''
        const w = mountMenu({...INGREDIENT, amount: 3, unit: UNIT, food: {...INGREDIENT.food, ...food}})
        mounted.push(w)
        await w.setProps({ingredientFactor: factor})
        ;(w.vm as any).menuOpen = true
        await flushPromises()
        return w
    }

    const row = (title: string) => [...document.body.querySelectorAll<HTMLElement>('.v-list-item')].find(r => r.textContent!.trim() === title)!
    async function choose(title: string) {
        row(title).click()
        await flushPromises()
    }
    const ticked = (title: string) => row(title).querySelector('.fa-check') !== null

    it('adds the scaled amount to the shopping list, ticks the row and reports it', async () => {
        const w = await open({shopping: 'False'})
        expect(ticked('Shopping')).toBe(false)

        await choose('Shopping')

        expect(addToShopping.mock.calls).toEqual([[{id: 1, name: 'Butter'}, 6, UNIT]])
        expect(removeFromShopping).not.toHaveBeenCalled()
        expect(ticked('Shopping')).toBe(true)
        expect(w.emitted('update:foodStatus')).toEqual([[{shopping: 'True'}]])
        expect(addPreparedMessage.mock.calls).toEqual([['CREATE_SUCCESS']])
    })

    it('takes a food that is on the list off it, and then shows what the server says is left', async () => {
        checkShoppingStatus.mockResolvedValue(false)
        const w = await open({shopping: 'True'})

        await choose('Shopping')

        expect(removeFromShopping.mock.calls[0][0]).toEqual({id: 1, name: 'Butter'})
        expect(addToShopping).not.toHaveBeenCalled()
        expect(checkShoppingStatus.mock.calls).toEqual([[1]])
        expect(ticked('Shopping')).toBe(false)
        expect(w.emitted('update:foodStatus')).toEqual([[{shopping: 'False'}]])
    })

    it('leaves the tick when the server says the food is still on the list after removing it', async () => {
        checkShoppingStatus.mockResolvedValue(true)
        const w = await open({shopping: 'True'})

        await choose('Shopping')

        expect(checkShoppingStatus.mock.calls).toEqual([[1]])
        expect(ticked('Shopping')).toBe(true)
    })

    it('keeps the tick and reports nothing when the removal is called off', async () => {
        removeFromShopping.mockResolvedValue(false)
        const w = await open({shopping: 'True'})

        await choose('Shopping')

        expect(checkShoppingStatus).not.toHaveBeenCalled()
        expect(ticked('Shopping')).toBe(true)
        expect(w.emitted('update:foodStatus')).toBeUndefined()
    })

    it('reports a failed add and leaves the food off the list', async () => {
        const failure = new Error('boom')
        addToShopping.mockRejectedValue(failure)
        const w = await open({shopping: 'False'})

        await choose('Shopping')

        expect(addError.mock.calls).toEqual([['CREATE_ERROR', failure]])
        expect(ticked('Shopping')).toBe(false)
        expect(w.emitted('update:foodStatus')).toBeUndefined()
    })

    it('adds once however often the row is pressed while the add is running', async () => {
        addToShopping.mockImplementation(() => new Promise(() => {}))
        await open({shopping: 'False'})

        await choose('Shopping')
        await choose('Shopping')

        expect(addToShopping).toHaveBeenCalledTimes(1)
    })

    it.each([[true, 'True'], [false, 'False']])('after the pantry dialog, shows and reports whether the food has entries (%s)', async (has, text) => {
        manageInventory.mockResolvedValue(has)
        const w = await open({inInventory: has ? 'False' : 'True'})

        await choose('Pantry')

        expect(manageInventory.mock.calls[0][0]).toEqual({id: 1, name: 'Butter'})
        expect(manageInventory.mock.calls[0][3]).toEqual({amount: 6, unit: UNIT})
        expect(ticked('Pantry')).toBe(has)
        expect(w.emitted('update:foodStatus')).toEqual([[{inInventory: text, foodOnhand: has}]])
    })

    it('reports a failed pantry change and changes nothing', async () => {
        const failure = new Error('boom')
        manageInventory.mockRejectedValue(failure)
        const w = await open({inInventory: 'True'})

        await choose('Pantry')

        expect(addError.mock.calls).toEqual([['UPDATE_ERROR', failure]])
        expect(ticked('Pantry')).toBe(true)
        expect(w.emitted('update:foodStatus')).toBeUndefined()
    })

    it('leaves the pantry state alone when the pantry dialog could not tell', async () => {
        manageInventory.mockResolvedValue(null)
        const w = await open({inInventory: 'True'})

        await choose('Pantry')

        expect(ticked('Pantry')).toBe(true)
        expect(w.emitted('update:foodStatus')).toBeUndefined()
    })

    it('switches Ignore shopping off for an ignored food', async () => {
        const w = await open({ignoreShopping: true})
        expect(ticked('IgnoreShopping')).toBe(true)

        await choose('IgnoreShopping')

        expect((apiMock as any).apiFoodPartialUpdate.mock.calls).toEqual([[{id: 1, patchedFood: {ignoreShopping: false}}]])
        expect(ticked('IgnoreShopping')).toBe(false)
        expect(w.emitted('update:foodStatus')).toEqual([[{ignoreShopping: false}]])
    })

    it('reports a failed Ignore shopping change and leaves it unticked', async () => {
        const failure = new Error('boom')
        ;(apiMock as any).apiFoodPartialUpdate.mockRejectedValue(failure)
        const w = await open()

        await choose('IgnoreShopping')

        expect(addError.mock.calls).toEqual([['UPDATE_ERROR', failure]])
        expect(ticked('IgnoreShopping')).toBe(false)
        expect(w.emitted('update:foodStatus')).toBeUndefined()
    })

    it('turns a scaled amount into a factor of the unscaled recipe amount', async () => {
        const w = await open({}, 2)

        const scaler = w.findComponent('.stub-scaler') as any
        scaler.vm.$emit('confirm', 12)

        expect(w.emitted('scale')).toEqual([[4]])
    })

    it('colours the trigger for a food on the shopping list in shopping mode', async () => {
        const w = await open({shopping: 'False'})
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        store.deviceSettings.recipe_contextMenuColor = 'shopping'
        await flushPromises()
        expect(w.get('.v-btn').attributes('style') ?? '').not.toContain('--v-theme-success')

        await choose('Shopping')

        expect(w.get('.v-btn').attributes('style')).toContain('--v-theme-success')
    })
})

describe('IngredientContextMenu follows the food it is given', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        document.body.innerHTML = ''
    })

    const tickedRow = (title: string) => [...document.body.querySelectorAll('.v-list-item')].find(row => row.textContent?.trim() === title)!.querySelector('.fa-check') !== null

    it.each([
        ['Shopping', {shopping: 'True'}],
        ['Pantry', {inInventory: 'True'}],
        ['Pantry', {foodOnhand: true}],
    ])('ticks and unticks the %s row when the food changes to %o and back', async (title, change) => {
        const w = mountMenu()
        ;(w.vm as any).menuOpen = true
        await flushPromises()
        expect(tickedRow(title)).toBe(false)

        await w.setProps({ingredient: {...INGREDIENT, food: {...INGREDIENT.food, ...change}}})
        await flushPromises()
        expect(tickedRow(title)).toBe(true)

        await w.setProps({ingredient: INGREDIENT})
        await flushPromises()
        expect(tickedRow(title)).toBe(false)
        w.unmount()
    })
})
