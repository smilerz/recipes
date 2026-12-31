/**
 * Tests for the RecipeViewSettingsDrawer.
 *
 * The drawer presents a consolidated "Ingredient display" panel (Summary/Detail
 * columns + a mobile live preview), gated to the recipe view, plus a "Card
 * display" panel shown wherever recipe cards appear. Binding is asserted via
 * data-test hooks so the tests survive visual layout changes.
 */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {flushPromises, mount, type VueWrapper} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'
import {ref} from 'vue'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeRecipeOverview, makeUserPreference} from '@/__tests__/factories'

const routeState = vi.hoisted(() => ({name: 'RecipeViewPage' as string | null}))
vi.mock('vue-router', async (imp) => ({
    ...(await imp<any>()),
    useRoute: () => ({query: {}, get name() { return routeState.name }}),
}))
vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_k: string, d: any) => ref(d)}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

import RecipeViewSettingsDrawer from '@/components/inputs/RecipeViewSettingsDrawer.vue'
import {useRecipeViewSettings} from '@/composables/useRecipeViewSettings'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {setTestDisplay} from '@/__tests__/testDisplay'

function mountDrawer({mobile = false} = {}) {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference() as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({
        legacy: false, locale: 'en',
        messages: {en: {
            IngredientMenu: 'Ingredient menu',
            HighlightWhen: 'Highlight when',
            OnHand: 'On hand',
            InShoppingList: 'In shopping list',
            Never: 'Never',
            IngredientDisplay: 'Ingredient display',
            CardDisplay: 'Card display',
            RecipeLayout: 'Recipe layout',
            Show_Time_Chips: 'Show time chips',
            Show_Servings: 'Show servings',
            Show_Created_By: 'Show created by',
            Show_Created_Date: 'Show created date',
            Show_Updated_Date: 'Show updated date',
            Show_Imported_From: 'Show imported from',
            Show_Rating: 'Show rating',
            Show_Author: 'Show author',
            Show_Last_Cooked: 'Show last cooked',
            Show_New_Badge: 'Show new badge',
            Show_Make_Now_Badge: 'Show make now badge',
            Show_Cook_Time: 'Show cook time',
            Max_Keywords: 'Max keywords',
            Menu_Items: 'Menu items',
            All: 'All',
            Edit: 'Edit',
            Add_to_Plan: 'Add to plan',
            Add_to_Shopping: 'Add to shopping',
            Edit_Books: 'Edit books',
            Log_Cooking: 'Log cooking',
            Edit_Photo: 'Edit photo',
            Property_Editor: 'Property editor',
            Share: 'Share',
            Export: 'Export',
            Duplicate: 'Duplicate',
            Print: 'Print',
            Delete: 'Delete',
        }},
        missingWarn: false, fallbackWarn: false,
    })
    setTestDisplay({mobileBreakpoint: mobile ? 9999 : 0})
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
    return mount(RecipeViewSettingsDrawer, {
        global: {
            plugins: [pinia, i18n, router],
            stubs: {
                // The preview renders real IngredientsTable rows; its internals are
                // covered by IngredientsTable's own tests, so stub it here.
                IngredientsTable: true,
                RecipeCard: {name: 'RecipeCard', props: ['recipe'], template: '<div class="stub-recipe-card"/>'},
                TabbedDrawer: {
                    props: ['modelValue', 'activeTab', 'pinned', 'pinnable', 'tabs', 'width', 'useSheet'],
                    template: '<div class="stub-drawer"><slot name="settings"/></div>',
                },
            },
        },
    })
}

function settings(w: ReturnType<typeof mountDrawer>) {
    return (w.vm.$pinia as any)._s.get('user_preference_store').deviceSettings
}

describe('RecipeViewSettingsDrawer (consolidated)', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        routeState.name = 'RecipeViewPage'
        const {isOpen, isPinned} = useRecipeViewSettings()
        isOpen.value = false
        isPinned.value = false
    })

    it('mounts without error', () => {
        expect(mountDrawer().exists()).toBe(true)
    })

    it('binds isOpen / isPinned to the useRecipeViewSettings singleton', async () => {
        const w = mountDrawer()
        const {isOpen, isPinned} = useRecipeViewSettings()
        isOpen.value = true
        expect(isOpen.value).toBe(true)
        isPinned.value = true
        expect(isPinned.value).toBe(true)
        await w.vm.$nextTick()
        const drawer = w.findComponent('.stub-drawer') as VueWrapper<any>
        expect([drawer.props('modelValue'), drawer.props('pinned')]).toEqual([true, true])
        drawer.vm.$emit('update:modelValue', false)
        expect([isOpen.value, isPinned.value]).toEqual([false, true])
        drawer.vm.$emit('update:pinned', false)
        expect(isPinned.value).toBe(false)
    })

    it('on the recipe view shows the Ingredient display + Recipe layout panels (Card display is card-context only)', () => {
        const w = mountDrawer()
        expect(w.findAll('.v-expansion-panel').length).toBe(2)
        expect(w.find('[data-test="ingredient-display-panel"]').exists()).toBe(true)
        expect(w.find('[data-test="recipe-layout-panel"]').exists()).toBe(true)
        expect(w.find('[data-test="card-display-panel"]').exists()).toBe(false)
    })

    it('summary and detail action switches write separate device-settings keys', async () => {
        const w = mountDrawer()
        const s = settings(w)
        // Start both off (independent of the shipped defaults) and let the DOM settle.
        s.recipe_overviewShowActions = false
        s.recipe_stepShowActions = false
        await w.vm.$nextTick()
        await w.find('[data-test="summary-actions"] input').setValue(true)
        expect(s.recipe_overviewShowActions).toBe(true)
        expect(s.recipe_stepShowActions).toBe(false)
        await w.find('[data-test="detail-actions"] input').setValue(true)
        expect(s.recipe_stepShowActions).toBe(true)
    })

    it('exposes inline-status switches for BOTH contexts (no longer desktop-only) and binds them', async () => {
        const w = mountDrawer()
        const s = settings(w)
        expect(w.find('[data-test="summary-status"]').exists()).toBe(true)
        expect(w.find('[data-test="detail-status"]').exists()).toBe(true)
        await w.find('[data-test="summary-status"] input').setValue(true)
        expect(s.recipe_overviewInlineStatus).toBe(true)
        await w.find('[data-test="detail-status"] input').setValue(true)
        expect(s.recipe_stepInlineStatus).toBe(true)
    })

    it('summary-only "start expanded" control exists', async () => {
        const w = mountDrawer()
        expect(w.find('[data-test="summary-expanded"]').exists()).toBe(true)
        const before = settings(w).recipe_overviewExpanded
        await w.find('[data-test="summary-expanded"] input').setValue(!before)
        expect(settings(w).recipe_overviewExpanded).toBe(!before)
    })

    it('checkboxes are a per-context setting (both Summary and Detail) writing separate keys', async () => {
        const w = mountDrawer()
        const s = settings(w)
        expect(w.find('[data-test="summary-checkboxes"]').exists()).toBe(true)
        expect(w.find('[data-test="detail-checkboxes"]').exists()).toBe(true)
        s.recipe_overviewShowCheckboxes = false
        s.recipe_stepShowCheckboxes = false
        await w.vm.$nextTick()
        await w.find('[data-test="summary-checkboxes"] input').setValue(true)
        expect(s.recipe_overviewShowCheckboxes).toBe(true)
        expect(s.recipe_stepShowCheckboxes).toBe(false)
        await w.find('[data-test="detail-checkboxes"] input').setValue(true)
        expect(s.recipe_stepShowCheckboxes).toBe(true)
    })

    it('shows the shared highlight-color select only when an actions toggle is on; options exclude substitute', async () => {
        const w = mountDrawer()
        const s = settings(w)
        s.recipe_overviewShowActions = false
        s.recipe_stepShowActions = false
        await w.vm.$nextTick()
        expect(w.find('[data-test="highlight-color"]').exists()).toBe(false)
        s.recipe_overviewShowActions = true
        await w.vm.$nextTick()
        expect(w.find('[data-test="highlight-color"]').exists()).toBe(true)
        // Read the select's items directly: Vuetify 4.2 no longer renders hidden native <option>s to scrape.
        const select = w.findComponent('[data-test="highlight-color"]') as VueWrapper<any>
        const options = (select.props('items') as {value: string}[]).map(i => i.value)
        expect(options).not.toContain('substitute')
        expect(options).toContain('onhand')
    })

    it('shows the shared substitutes-expanded switch only when an actions toggle is on, and binds it', async () => {
        const w = mountDrawer()
        const s = settings(w)
        s.recipe_overviewShowActions = false
        s.recipe_stepShowActions = false
        s.recipe_substitutesExpandedByDefault = false
        await w.vm.$nextTick()
        expect(w.find('[data-test="substitutes-expanded"]').exists()).toBe(false)
        s.recipe_overviewShowActions = true
        await w.vm.$nextTick()
        expect(w.find('[data-test="substitutes-expanded"]').exists()).toBe(true)
        await w.find('[data-test="substitutes-expanded"] input').setValue(true)
        expect(s.recipe_substitutesExpandedByDefault).toBe(true)
    })

    it('shows the shared truncate-length field only when a notes display is "truncate"', async () => {
        const w = mountDrawer()
        const s = settings(w)
        s.recipe_overviewNotesDisplay = 'bubble'
        s.recipe_stepNotesDisplay = 'bubble'
        await w.vm.$nextTick()
        expect(w.find('[data-test="truncate-length"]').exists()).toBe(false)
        s.recipe_stepNotesDisplay = 'truncate'
        await w.vm.$nextTick()
        expect(w.find('[data-test="truncate-length"]').exists()).toBe(true)
    })

    it('renders summary and detail live previews on mobile', () => {
        const w = mountDrawer({mobile: true})
        expect(w.find('[data-test="preview-summary"]').exists()).toBe(true)
        expect(w.find('[data-test="preview-detail"]').exists()).toBe(true)
    })

    it('omits the live preview on desktop (the table cannot be shown faithfully in the narrow drawer)', () => {
        const w = mountDrawer({mobile: false})
        expect(w.find('[data-test="preview-summary"]').exists()).toBe(false)
        expect(w.find('[data-test="preview-detail"]').exists()).toBe(false)
    })

    it('renders only the Card display panel on a card-context route (Ingredient/Recipe-layout are recipe-only)', () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        expect(w.findAll('.v-expansion-panel').length).toBe(1)
        expect(w.find('[data-test="card-display-panel"]').exists()).toBe(true)
    })

    it('seeds the seven Recipe Layout defaults to true on deviceSettings', () => {
        mountDrawer()
        const store = useUserPreferenceStore()
        expect(store.deviceSettings.recipe_showAuthor).toBe(true)
        expect(store.deviceSettings.recipe_showTimeChips).toBe(true)
        expect(store.deviceSettings.recipe_showServings).toBe(true)
        expect(store.deviceSettings.recipe_showFootCreatedBy).toBe(true)
        expect(store.deviceSettings.recipe_showFootCreatedDate).toBe(true)
        expect(store.deviceSettings.recipe_showFootUpdatedDate).toBe(true)
        expect(store.deviceSettings.recipe_showFootImportedFrom).toBe(true)
    })

    it('renders the Recipe Layout panel when route is RecipeViewPage', () => {
        routeState.name = 'RecipeViewPage'
        const w = mountDrawer()
        expect(w.find('[data-test="recipe-layout-panel"]').exists()).toBe(true)
    })

    it('hides the Recipe Layout panel on card-context routes (e.g. SearchPage)', () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        expect(w.find('[data-test="recipe-layout-panel"]').exists()).toBe(false)
    })

    // The two ingredient-display columns are the overview context and the step
    // context. They are labelled "Overview" / "Steps" (was "Summary" / "Detail").
    // Guard the rename so a rebase can't silently revert it. Kept inside this
    // describe so it inherits the beforeEach that renders the panel (on branches
    // where the panel is route-gated, that beforeEach sets the required route).
    it('labels the two ingredient-display columns Overview and Steps', () => {
        const heads = mountDrawer().findAll('.col-head').map(e => e.text())
        expect(heads).toEqual(['Overview', 'Steps'])
    })
})

describe('Card Display panel + recipe-view gating', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        const {isOpen, isPinned} = useRecipeViewSettings()
        isOpen.value = false
        isPinned.value = false
        routeState.name = 'SearchPage'
    })

    it('renders the Card Display panel on a card-context route (e.g. SearchPage)', () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        expect(w.find('[data-test="card-display-panel"]').exists()).toBe(true)
    })

    it.each(['StartPage', 'BookEntryPage', 'MealPlanPage'])(
        'renders Card Display panel on card-context route %s',
        (routeName) => {
            routeState.name = routeName
            const w = mountDrawer()
            expect(w.find('[data-test="card-display-panel"]').exists()).toBe(true)
        }
    )

    it('hides Card Display panel when route is not a card context (e.g. RecipeViewPage)', () => {
        // Card Display is for card contexts only. RecipeViewPage shows
        // a single recipe in detail, not cards, so the panel is gated out.
        routeState.name = 'RecipeViewPage'
        const w = mountDrawer()
        expect(w.find('[data-test="card-display-panel"]').exists()).toBe(false)
    })

    it('hides Card Display panel on non-card non-recipe routes (e.g. SettingsPage)', () => {
        routeState.name = 'SettingsPage'
        const w = mountDrawer()
        expect(w.find('[data-test="card-display-panel"]').exists()).toBe(false)
    })

    it('hides the Ingredient display panel when not on the recipe view', () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        expect(w.find('[data-test="ingredient-display-panel"]').exists()).toBe(false)
    })

    it('shows the Ingredient display panel on the recipe view', () => {
        routeState.name = 'RecipeViewPage'
        const w = mountDrawer()
        expect(w.find('[data-test="ingredient-display-panel"]').exists()).toBe(true)
    })

    it('Show Cook Time switch is rendered in Card Display panel and defaults ON', () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        // Default-true preserves the current behaviour where cook time
        // shows unconditionally on the card.
        expect(store.deviceSettings.card_show_cook_time).toBe(true)
        const cookTimeSwitch = w.findAll('.v-switch').find(s => s.text().includes('Show cook time'))
        expect(cookTimeSwitch, 'Show cook time switch should exist').toBeTruthy()
    })

    it('toggling Show Cook Time updates deviceSettings.card_show_cook_time', async () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        const cookTimeSwitch = w.findAll('.v-switch').find(s => s.text().includes('Show cook time'))
        await cookTimeSwitch!.find('input').setValue(false)
        expect(store.deviceSettings.card_show_cook_time).toBe(false)
    })

    it('toggling Show Rating updates deviceSettings.card_showRating', async () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        const showRating = w.findAll('.v-switch').find(s => s.text().includes('Show rating'))
        expect(showRating, 'Show rating switch should exist').toBeTruthy()
        await showRating!.find('input').setValue(true)
        expect(store.deviceSettings.card_showRating).toBe(true)
    })

    it('toggling Show Make Now Badge updates deviceSettings.card_showMakeNowBadge, which is off by default', async () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        expect(store.deviceSettings.card_showMakeNowBadge).toBe(false)
        const makeNow = w.findAll('.v-switch').find(s => s.text().includes('Show make now badge'))
        expect(makeNow, 'Show make now badge switch should exist').toBeTruthy()
        await makeNow!.find('input').setValue(true)
        expect(store.deviceSettings.card_showMakeNowBadge).toBe(true)
    })

    it('has the same plain switch label for make now as the other card switches, no icon of its own', () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        const makeNow = w.findAll('.v-switch').find(s => s.text().includes('Show make now badge'))
        expect(makeNow, 'Show make now badge switch should exist').toBeTruthy()
        expect(makeNow!.find('.fa-utensils').exists()).toBe(false)
    })

    describe('sample card of the card display panel', () => {
        beforeEach(() => {
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [makeRecipeOverview({makenow: null, rating: null} as any)], count: 1})
            useRecipeViewSettings().isOpen.value = false
        })

        it('is shown once the drawer is open on a page with recipe cards, with every optional element on it', async () => {
            routeState.name = 'SearchPage'
            useRecipeViewSettings().isOpen.value = true
            const w = mountDrawer()
            await flushPromises()
            const card = w.findComponent({name: 'RecipeCard'})
            expect(card.exists()).toBe(true)
            expect(card.props('recipe')).toMatchObject({_new: true, makenow: true, rating: 4.5})
        })

        it('has as many keywords as the card is set to show, and follows the setting', async () => {
            routeState.name = 'SearchPage'
            useRecipeViewSettings().isOpen.value = true
            const w = mountDrawer()
            await flushPromises()
            const keywords = () => (w.findComponent({name: 'RecipeCard'}).props('recipe') as any).keywords.length
            expect(settings(w).card_maxKeywords).toBe(3)
            expect(keywords()).toBe(3)
            settings(w).card_maxKeywords = 10
            await flushPromises()
            expect(keywords()).toBe(10)
        })

        it('is not loaded while the drawer is closed, the drawer is part of every page', async () => {
            routeState.name = 'SearchPage'
            mountDrawer()
            await flushPromises()
            expect(apiMock.apiRecipeList).not.toHaveBeenCalled()
        })

        it('is not loaded on a page without recipe cards', async () => {
            routeState.name = 'RecipeViewPage'
            useRecipeViewSettings().isOpen.value = true
            const w = mountDrawer()
            await flushPromises()
            expect(apiMock.apiRecipeList).not.toHaveBeenCalled()
            expect(w.findComponent({name: 'RecipeCard'}).exists()).toBe(false)
        })

        it('is loaded when the drawer is opened later, and only once however often it is opened', async () => {
            routeState.name = 'SearchPage'
            const w = mountDrawer()
            await flushPromises()
            const {isOpen} = useRecipeViewSettings()
            isOpen.value = true
            await flushPromises()
            isOpen.value = false
            isOpen.value = true
            await flushPromises()
            expect(apiMock.apiRecipeList).toHaveBeenCalledTimes(1)
            expect(w.findComponent({name: 'RecipeCard'}).exists()).toBe(true)
        })
    })

    it('checking a menu item adds it to card_visibleMenuItems', async () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        expect(store.deviceSettings.card_visibleMenuItems).not.toContain('book')
        const bookCheckbox = w.findAll('.v-checkbox').find(c => c.text().includes('Edit books'))
        expect(bookCheckbox, 'Edit books checkbox should exist').toBeTruthy()
        await bookCheckbox!.find('input[type="checkbox"]').setValue(true)
        expect(store.deviceSettings.card_visibleMenuItems).toContain('book')
    })

    it('unchecking a default-on menu item removes it from card_visibleMenuItems', async () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        expect(store.deviceSettings.card_visibleMenuItems).toContain('edit')
        const editCheckbox = w.findAll('.v-checkbox').find(c => c.text().includes('Edit') && !c.text().includes('Photo'))
        expect(editCheckbox, 'Edit checkbox should exist').toBeTruthy()
        await editCheckbox!.find('input[type="checkbox"]').setValue(false)
        expect(store.deviceSettings.card_visibleMenuItems).not.toContain('edit')
    })

    it('the max-keywords select is present and bound to card_maxKeywords', async () => {
        routeState.name = 'SearchPage'
        const w = mountDrawer()
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        const select = w.findAll('.v-select').find(s => s.text().includes('Max keywords'))
        expect(select, 'Max keywords select should exist').toBeTruthy()
        store.deviceSettings.card_maxKeywords = 5
        await w.vm.$nextTick()
        expect(store.deviceSettings.card_maxKeywords).toBe(5)
        const control = w.findAllComponents({name: 'VSelect'}).find(c => c.props('label') === 'Max keywords')!
        expect(control.props('modelValue')).toBe(5)
        expect((control.props('items') as any[]).map(i => [i.title, i.value])).toEqual([['3', 3], ['5', 5], ['10', 10], ['All', 0]])
        control.vm.$emit('update:modelValue', 10)
        expect(store.deviceSettings.card_maxKeywords).toBe(10)
    })
})

describe('RecipeViewSettingsDrawer: layout and card switches, selects and truncate length write their own setting', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        useRecipeViewSettings().isOpen.value = false
    })

    const changed = (before: Record<string, unknown>, after: Record<string, unknown>) =>
        Object.keys(after).filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    const copy = (value: Record<string, unknown>) => JSON.parse(JSON.stringify(value))

    it.each([
        ['RecipeViewPage', 'Show author', 'recipe_showAuthor'],
        ['RecipeViewPage', 'Show time chips', 'recipe_showTimeChips'],
        ['RecipeViewPage', 'Show servings', 'recipe_showServings'],
        ['RecipeViewPage', 'Show created by', 'recipe_showFootCreatedBy'],
        ['RecipeViewPage', 'Show created date', 'recipe_showFootCreatedDate'],
        ['RecipeViewPage', 'Show updated date', 'recipe_showFootUpdatedDate'],
        ['RecipeViewPage', 'Show imported from', 'recipe_showFootImportedFrom'],
        ['SearchPage', 'Show rating', 'card_showRating'],
        ['SearchPage', 'Show author', 'card_showAuthor'],
        ['SearchPage', 'Show last cooked', 'card_showLastCooked'],
        ['SearchPage', 'Show new badge', 'card_showNewBadge'],
        ['SearchPage', 'Show make now badge', 'card_showMakeNowBadge'],
        ['SearchPage', 'Show cook time', 'card_show_cook_time'],
    ])('on %s the switch "%s" flips %s and nothing else', async (route, label, key) => {
        routeState.name = route
        const w = mountDrawer()
        const s = settings(w)
        const before = copy(s)
        const input = w.findAll('.v-switch').find(c => c.text() === label)!.find('input')
        expect((input.element as HTMLInputElement).checked).toBe(before[key])

        await input.setValue(!before[key])

        expect(changed(before, s)).toEqual([key])
        expect(s[key]).toBe(!before[key])
    })

    it.each([
        ['highlight-color', 'recipe_contextMenuColor', 'shopping'],
        ['summary-notes', 'recipe_overviewNotesDisplay', 'inline'],
        ['detail-notes', 'recipe_stepNotesDisplay', 'inline'],
    ])('the %s select writes %s and nothing else', async (hook, key, value) => {
        routeState.name = 'RecipeViewPage'
        const w = mountDrawer()
        const s = settings(w)
        s.recipe_overviewShowActions = true
        await w.vm.$nextTick()
        const before = copy(s)
        const select = w.findComponent(`[data-test="${hook}"]`) as VueWrapper<any>
        expect(select.props('modelValue')).toBe(before[key])

        select.vm.$emit('update:modelValue', value)

        expect(changed(before, s)).toEqual([key])
        expect(s[key]).toBe(value)
    })

    it('stores the truncate length as a number', async () => {
        routeState.name = 'RecipeViewPage'
        const w = mountDrawer()
        const s = settings(w)
        s.recipe_overviewNotesDisplay = 'truncate'
        await w.vm.$nextTick()

        await w.find('[data-test="truncate-length"] input').setValue('42')

        expect(s.recipe_notesTruncateLength).toBe(42)
    })
})
