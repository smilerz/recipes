/**
 * Regression coverage for IngredientsTable inline onhand / substitute
 * rendering.
 *
 * The inline yellow "substitute available" icon + names block must be
 * gated on the food itself NOT being onhand (bug: names used to appear
 * alongside the green onhand icon). Names source is food.availableSubstitutes
 * (the onhand subset), not the full substitute M2M list.
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'
import {reactive, ref} from 'vue'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeUserPreference} from '@/__tests__/factories'

vi.mock('vue-router', async (imp) => ({...(await imp<any>()), useRoute: () => ({query: {}})}))
vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_k: string, d: any) => ref(d)}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

import IngredientsTable from '@/components/display/IngredientsTable.vue'
import PantryJarIndicator from '@/components/display/PantryJarIndicator.vue'
import {setTestDisplay} from '@/__tests__/testDisplay'

function makeIngredient(overrides: any = {}): any {
    return {
        id: 1,
        amount: 1,
        food: {id: 1, name: 'Butter', foodOnhand: false, substitute: [], availableSubstitutes: [], substituteOnhand: false, ...overrides.food},
        unit: {id: 1, name: 'tbsp'},
        note: '',
        noAmount: false,
        order: 0,
        originalText: 'Butter',
        alwaysUsePluralUnit: false,
        alwaysUsePluralFood: false,
        checked: false,
        isHeader: false,
        ...overrides,
    }
}

function mountTable(ingredients: any[], context: 'overview' | 'step' = 'overview', showActions = false) {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference() as any
            // Force inline status on so the block renders
            store.deviceSettings.recipe_overviewInlineStatus = true
            store.deviceSettings.recipe_stepInlineStatus = true
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {SubstituteAvailable: 'i18n-sub[{names}]'}}, missingWarn: false, fallbackWarn: false})
    setTestDisplay({mobileBreakpoint: 0})
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
    return mount(IngredientsTable, {
        props: {modelValue: ingredients, ingredientFactor: 1, showCheckbox: false, showActions, context},
        global: {
            plugins: [pinia, i18n, router],
            stubs: {
                IngredientContextMenu: {name: 'IngredientContextMenu', template: '<div class="stub-ctxmenu"/>', emits: ['scale', 'update:foodStatus']},
            },
        },
    })
}

describe('IngredientsTable inline onhand / substitute', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        sessionStorage.clear()
    })

    it("applies IngredientContextMenu's update:foodStatus to the ingredient food (live jar)", async () => {
        // the table edits the ingredient in place, so it is given reactive data, as the recipe page does; a plain object is
        // not made reactive by @vue/test-utils 2.6 any more, and would change without the table redrawing
        const ing = reactive(makeIngredient({food: {inInventory: 'False', availableSubstitutes: [], substituteOnhand: false}}))
        const w = mountTable([ing], 'step', true)
        expect(w.findComponent(PantryJarIndicator).exists()).toBe(false)

        // Menu reports a status change; IngredientsTable (the model owner) applies it.
        const menu = w.findComponent({name: 'IngredientContextMenu'})
        menu.vm.$emit('update:foodStatus', {inInventory: 'True', foodOnhand: true})
        await w.vm.$nextTick()

        expect(w.findComponent(PantryJarIndicator).exists()).toBe(true)  // pantry jar shows reactively
    })

    it('renders the pantry jar and no substitute names when food is on hand', () => {
        const ing = makeIngredient({food: {inInventory: 'True', availableSubstitutes: [{id: 2, name: 'Margarine'}], substituteOnhand: true}})
        const w = mountTable([ing])
        expect(w.findComponent(PantryJarIndicator).exists()).toBe(true)
        // Substitute names must NOT appear when the food itself is on hand
        expect(w.html()).not.toContain('Margarine')
    })

    it('renders yellow substitute icon and available-substitute names when food is not onhand', () => {
        const ing = makeIngredient({food: {
            foodOnhand: false,
            substitute: [{id: 2, name: 'Margarine'}, {id: 3, name: 'Ghee'}],
            availableSubstitutes: [{id: 2, name: 'Margarine'}],
            substituteOnhand: true,
        }})
        const w = mountTable([ing])
        const html = w.html()
        expect(html).toContain('fa-right-left')
        // Names list is the onhand subset (Margarine only), not the full substitute M2M (which also contains Ghee)
        expect(html).toContain('Margarine')
        expect(html).not.toContain('Ghee')
    })

    it('renders no icons and no names when nothing is onhand and no available substitute', () => {
        const ing = makeIngredient({food: {foodOnhand: false, availableSubstitutes: [], substituteOnhand: false, substitute: [{id: 2, name: 'Margarine'}]}})
        const w = mountTable([ing])
        const html = w.html()
        expect(html).not.toContain('fa-clipboard-check')
        expect(html).not.toContain('fa-right-left')
        expect(html).not.toContain('Margarine')
    })

    it('substitute names use availableSubstitutes not substitute when the lists differ', () => {
        const ing = makeIngredient({food: {
            foodOnhand: false,
            substitute: [{id: 99, name: 'FullListName'}],
            availableSubstitutes: [{id: 2, name: 'OnhandName'}],
            substituteOnhand: true,
        }})
        const w = mountTable([ing])
        const html = w.html()
        expect(html).toContain('OnhandName')
        expect(html).not.toContain('FullListName')
    })

    // Inline text shows a randomly-picked available substitute (not always the
    // first — that was the original defect this session). The aria-label on
    // the yellow icon still lists all for screen readers.
    it('inline substitute text renders exactly one availableSubstitute, chosen randomly', () => {
        const ing = makeIngredient({food: {
            id: 41,
            foodOnhand: false,
            availableSubstitutes: [
                {id: 2, name: 'Alpha'},
                {id: 3, name: 'Beta'},
                {id: 4, name: 'Gamma'},
            ],
            substituteOnhand: true,
        }})
        // Steer the pick to the last entry, proving it's no longer hardcoded to index 0.
        const mathSpy = vi.spyOn(Math, 'random').mockReturnValue(0.99)
        try {
            const w = mountTable([ing])
            const visible = w.find('.text-body-small.text-medium-emphasis').text()
            expect(visible).toContain('Gamma')
            expect(visible).not.toContain('Alpha')
            expect(visible).not.toContain('Beta')
            expect(visible).not.toContain(',')
        } finally {
            mathSpy.mockRestore()
        }
    })

    it('inline substitute text with a single availableSubstitute renders that one name', () => {
        const ing = makeIngredient({food: {
            foodOnhand: false,
            availableSubstitutes: [{id: 2, name: 'Solo'}],
            substituteOnhand: true,
        }})
        const w = mountTable([ing])
        expect(w.html()).toContain('Solo')
    })

    // The substitute icon's aria-label must be localized (via $t), not a
    // hardcoded English string — guards the SubstituteAvailable i18n key.
    it('substitute icon aria-label is localized and lists the available substitutes', () => {
        const ing = makeIngredient({food: {
            foodOnhand: false,
            availableSubstitutes: [{id: 2, name: 'Margarine'}, {id: 3, name: 'Ghee'}],
            substituteOnhand: true,
        }})
        const w = mountTable([ing])
        const icon = w.find('.fa-right-left')
        // Distinctive test translation proves the label is localized via $t,
        // not the hardcoded English "Substitute available: ...".
        expect(icon.attributes('aria-label')).toBe('i18n-sub[Margarine, Ghee]')
    })
})

describe('IngredientsTable note truncation', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    function mountWithTruncate(ingredients: any[], truncateLen: number) {
        const prePopulate: PiniaPlugin = ({store}) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
                store.deviceSettings.recipe_overviewInlineStatus = true
                store.deviceSettings.recipe_stepInlineStatus = true
                store.deviceSettings.recipe_overviewNotesDisplay = 'truncate'
                store.deviceSettings.recipe_stepNotesDisplay = 'truncate'
                store.deviceSettings.recipe_notesTruncateLength = truncateLen
            }
        }
        const pinia = createPinia()
        pinia.use(prePopulate)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {SubstituteAvailable: 'i18n-sub[{names}]'}}, missingWarn: false, fallbackWarn: false})
        setTestDisplay({mobileBreakpoint: 0})
        const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
        return mount(IngredientsTable, {
            props: {modelValue: ingredients, ingredientFactor: 1, showCheckbox: false, showActions: false, context: 'overview'},
            global: {
                plugins: [pinia, i18n, router],
                stubs: {IngredientContextMenu: {template: '<div class="stub-ctxmenu"/>'}},
            },
        })
    }

    it('truncate length shrinks by inline substitute text length so the row stays within the user budget', () => {
        const note = 'abcdefghijklmnopqrstuvwxyz0123456789' // 36 chars
        const subName = 'XYZABC' // 6 chars
        const ing = makeIngredient({
            note,
            food: {
                foodOnhand: false,
                availableSubstitutes: [{id: 2, name: subName}],
                substituteOnhand: true,
            },
        })
        // Budget 25. Without substitute: truncate to 25 → 'abcdefghijklmnopqrstuvwxy...'.
        // With 6-char substitute + 3 framing chars (' (x)'), budget shrinks to
        // 25 - 9 = 16 → 'abcdefghijklmnop...'.
        const w = mountWithTruncate([ing], 25)
        const html = w.html()
        expect(html).toContain(subName) // substitute still rendered
        // The long-truncation prefix ('abcdefghijklmnopqrstuvwxy') MUST NOT appear
        expect(html).not.toContain('abcdefghijklmnopqrstuvwxy')
        // The short-truncation prefix ('abcdefghijklmnop') MUST appear
        expect(html).toContain('abcdefghijklmnop')
    })

    it('truncate length falls back to full user budget when no substitute is shown (food onhand)', () => {
        const note = 'abcdefghijklmnopqrstuvwxyz0123456789'
        const ing = makeIngredient({
            note,
            food: {
                inInventory: 'True', // on hand → no substitute text even if availableSubstitutes present
                availableSubstitutes: [{id: 2, name: 'XYZABC'}],
                substituteOnhand: true,
            },
        })
        const w = mountWithTruncate([ing], 25)
        const html = w.html()
        // Full 25-char budget used
        expect(html).toContain('abcdefghijklmnopqrstuvwxy')
    })
})

describe('IngredientsTable mobile Option-C list layout', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        sessionStorage.clear()
    })

    function mountTableMobile(ingredients: any[], context: 'overview' | 'step' = 'step', extraProps: any = {}) {
        const prePopulate: PiniaPlugin = ({store}) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = makeUserPreference() as any
                store.deviceSettings.recipe_overviewInlineStatus = true
                store.deviceSettings.recipe_stepInlineStatus = true
            }
        }
        const pinia = createPinia()
        pinia.use(prePopulate)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {SubstituteAvailable: 'i18n-sub[{names}]'}}, missingWarn: false, fallbackWarn: false})
        setTestDisplay({mobileBreakpoint: 9999})
        const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
        return mount(IngredientsTable, {
            props: {modelValue: ingredients, ingredientFactor: 1, showCheckbox: true, showActions: true, context, ...extraProps},
            global: {
                plugins: [pinia, i18n, router],
                stubs: {IngredientContextMenu: {template: '<div class="stub-ctxmenu"/>'}},
            },
        })
    }

    it('renders a v-list-item row (data-test=ingredient-item) on mobile, not a data table', () => {
        const w = mountTableMobile([makeIngredient()])
        expect(w.find('[data-test="ingredient-item"]').exists()).toBe(true)
    })

    it('shows the actions kebab on mobile when showActions', () => {
        const w = mountTableMobile([makeIngredient()], 'step', {showActions: true})
        expect(w.find('.stub-ctxmenu').exists()).toBe(true)
    })

    it('hides the kebab on mobile when not showActions', () => {
        const w = mountTableMobile([makeIngredient()], 'step', {showActions: false})
        expect(w.find('.stub-ctxmenu').exists()).toBe(false)
    })

    it('substitute chip lists the on-hand substitutes (availableSubstitutes) with +N for extras', () => {
        const mathSpy = vi.spyOn(Math, 'random').mockReturnValue(0)  // deterministic pick for this assertion
        try {
            const ing = makeIngredient({food: {foodOnhand: false, availableSubstitutes: [{id: 2, name: 'Margarine'}, {id: 3, name: 'Ghee'}]}})
            const chip = mountTableMobile([ing]).find('[data-test="ingredient-substitute"]')
            expect(chip.exists()).toBe(true)
            expect(chip.text()).toContain('Margarine')
            expect(chip.text()).toContain('+1')
        } finally {
            mathSpy.mockRestore()
        }
    })

    // Regression: 9a5608d2c ("show first substitute deterministically") existed because an earlier
    // random-pick attempt only wired substituteText(), so the desktop hint and mobile chip could
    // disagree. Both must read the SAME pick, cached by food id.
    it('inline text and mobile chip agree on the same substitute pick for the same food', () => {
        const food = {id: 42, foodOnhand: false, availableSubstitutes: [
            {id: 2, name: 'Alpha'}, {id: 3, name: 'Beta'}, {id: 4, name: 'Gamma'},
        ], substituteOnhand: true}
        const mathSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5)  // steers off index 0
        try {
            const textVisible = mountTable([makeIngredient({food})]).find('.text-body-small.text-medium-emphasis').text()
            const picked = ['Alpha', 'Beta', 'Gamma'].find(n => textVisible.includes(n))
            expect(picked).toBeDefined()

            mathSpy.mockReturnValue(0)  // if the chip re-rolled independently it would now show Alpha
            const chipText = mountTableMobile([makeIngredient({food})]).find('[data-test="ingredient-substitute"]').text()
            expect(chipText).toContain(picked!)
        } finally {
            mathSpy.mockRestore()
        }
    })

    it("a food's substitute pick is stable across remounts within the same session", () => {
        const food = {id: 43, foodOnhand: false, availableSubstitutes: [
            {id: 2, name: 'Alpha'}, {id: 3, name: 'Beta'}, {id: 4, name: 'Gamma'},
        ], substituteOnhand: true}
        const mathSpy = vi.spyOn(Math, 'random').mockReturnValue(0.99)  // steers to Gamma
        try {
            const first = mountTable([makeIngredient({food})]).find('.text-body-small.text-medium-emphasis').text()
            expect(first).toContain('Gamma')

            mathSpy.mockReturnValue(0)  // would steer to Alpha if the pick re-rolled on remount
            const second = mountTable([makeIngredient({food})]).find('.text-body-small.text-medium-emphasis').text()
            expect(second).toContain('Gamma')
        } finally {
            mathSpy.mockRestore()
        }
    })

    it('no chip when the food has substitutes DEFINED but none on hand (availableSubstitutes empty)', () => {
        const ing = makeIngredient({food: {foodOnhand: false, availableSubstitutes: [], substitute: [{id: 2, name: 'Ghee'}]}})
        expect(mountTableMobile([ing]).find('[data-test="ingredient-substitute"]').exists()).toBe(false)
    })

    it('no substitute chip when there are no substitutes', () => {
        const w = mountTableMobile([makeIngredient()])
        expect(w.find('[data-test="ingredient-substitute"]').exists()).toBe(false)
    })

    it('truncate mode shows a trailing ellipsis and expands the note when clicked', async () => {
        const longNote = 'use the freshest bunch you can find, stems removed and finely minced'
        const w = mountTableMobile([makeIngredient({note: longNote})])
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        store.deviceSettings.recipe_stepNotesDisplay = 'truncate'
        store.deviceSettings.recipe_notesTruncateLength = 20
        await w.vm.$nextTick()

        const note = w.find('[data-test="ingredient-note"]')
        expect(note.exists()).toBe(true)
        expect(note.text()).toContain('...') // ellipsis is the truncation cue
        expect(note.text()).not.toContain('finely minced')

        await note.trigger('click')
        expect(w.find('[data-test="ingredient-note"]').text()).toContain('finely minced')
    })

    describe('showNotes', () => {
        async function mountWithNote(mode: string, extraProps: any = {}) {
            const w = mountTableMobile([makeIngredient({note: 'finely chopped'})], 'step', extraProps)
            const store = (w.vm.$pinia as any)._s.get('user_preference_store')
            store.deviceSettings.recipe_stepNotesDisplay = mode
            await w.vm.$nextTick()
            return w
        }

        it.each(['inline', 'truncate'])('%s mode shows the note by default', async (mode) => {
            expect((await mountWithNote(mode)).text()).toContain('finely chopped')
        })

        it('bubble mode shows a note bubble by default', async () => {
            expect((await mountWithNote('bubble')).find('.fa-comment').exists()).toBe(true)
        })

        it.each(['inline', 'truncate', 'bubble'])('%s mode shows no note when showNotes is false', async (mode) => {
            const w = await mountWithNote(mode, {showNotes: false})
            expect(w.text()).not.toContain('finely chopped')
            expect(w.find('.fa-comment').exists()).toBe(false)
            expect(w.find('[data-test="ingredient-note"]').exists()).toBe(false)
        })
    })
})

describe('IngredientsTable showNotes on the desktop table', () => {
    function mountDesktop(extraProps: any = {}) {
        const prePopulate: PiniaPlugin = ({store}) => {
            if (store.$id === 'user_preference_store') store.userSettings = makeUserPreference() as any
        }
        const pinia = createPinia()
        pinia.use(prePopulate)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        setTestDisplay({mobileBreakpoint: 0})
        const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
        return mount(IngredientsTable, {
            props: {modelValue: [makeIngredient({note: 'finely chopped'})], ingredientFactor: 1, showCheckbox: false, context: 'step', ...extraProps},
            global: {plugins: [pinia, i18n, router], stubs: {IngredientContextMenu: {template: '<div class="stub-ctxmenu"/>'}}},
        })
    }

    async function withNotes(mode: string, extraProps: any = {}, printMode = false) {
        const w = mountDesktop(extraProps)
        const store = (w.vm.$pinia as any)._s.get('user_preference_store')
        store.deviceSettings.recipe_stepNotesDisplay = mode
        store.isPrintMode = printMode
        await w.vm.$nextTick()
        return w
    }

    it.each(['inline', 'truncate'])('%s mode shows the note by default', async (mode) => {
        expect((await withNotes(mode)).text()).toContain('finely chopped')
    })

    it('bubble mode shows a note bubble by default', async () => {
        expect((await withNotes('bubble')).find('.fa-comment').exists()).toBe(true)
    })

    it.each(['inline', 'truncate', 'bubble'])('%s mode shows no note when showNotes is false', async (mode) => {
        const w = await withNotes(mode, {showNotes: false})
        expect(w.text()).not.toContain('finely chopped')
        expect(w.find('.fa-comment').exists()).toBe(false)
    })

    it('print mode shows the note by default', async () => {
        expect((await withNotes('bubble', {}, true)).text()).toContain('finely chopped')
    })

    it('print mode shows no note either when showNotes is false', async () => {
        expect((await withNotes('bubble', {showNotes: false}, true)).text()).not.toContain('finely chopped')
    })
})

describe('IngredientsTable rows: amounts, links, header rows and ticking off', () => {
    afterEach(() => {
        document.body.innerHTML = ''
    })
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        sessionStorage.clear()
    })

    function mountRows(ingredients: any[], {mobile = false, ingredientFactor = 1, showCheckbox = true} = {}) {
        const pinia = createPinia()
        pinia.use(({store}) => {
            if (store.$id === 'user_preference_store') {
                const prefs = makeUserPreference() as any
                prefs.useFractions = false
                store.userSettings = prefs
            }
        })
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        setTestDisplay({mobileBreakpoint: mobile ? 9999 : 0})
        const router = createRouter({history: createMemoryHistory(), routes: [
            {path: '/', component: {template: '<div/>'}},
            {path: '/recipe/:id', name: 'RecipeViewPage', component: {template: '<div/>'}},
        ]})
        return mount(IngredientsTable, {
            // a checkbox only reports a click while it is in the document
            attachTo: document.body,
            props: {modelValue: ingredients, ingredientFactor, showCheckbox},
            global: {plugins: [pinia, i18n, router]},
        })
    }
    const rows = (w: ReturnType<typeof mountRows>, mobile: boolean) => w.findAll(mobile ? '[data-test="ingredient-item"]' : 'tbody tr')
    const layouts = [['desktop', false], ['mobile', true]] as const

    it.each(layouts)('multiplies the amount by the ingredient factor (%s)', (_layout, mobile) => {
        const row = rows(mountRows([makeIngredient({amount: 2})], {mobile, ingredientFactor: 3, showCheckbox: false}), mobile)[0]

        expect(row.text()).toContain('6')
        expect(row.text()).not.toContain('2')
    })

    it.each(layouts)('shows neither amount nor unit for a line without an amount (%s)', (_layout, mobile) => {
        const w = mountRows([makeIngredient({id: 1, amount: 4, noAmount: true}), makeIngredient({id: 2, amount: 0})], {mobile, showCheckbox: false})

        expect(rows(w, mobile)).toHaveLength(2)
        for (const row of rows(w, mobile)) {
            expect(row.text()).toBe('Butter')
        }
    })

    it('shows a header line as its note alone, across the table', () => {
        const w = mountRows([makeIngredient({isHeader: true, note: 'For the sauce'})])

        const cells = w.findAll('tbody td')
        expect(cells).toHaveLength(1)
        expect(cells[0].text()).toBe('For the sauce')
        expect(cells[0].attributes('colspan')).toBe('5')
        expect(w.find('input[type="checkbox"]').exists()).toBe(false)
    })

    it.each(layouts)('links a food to its recipe, else to its web page in a new tab (%s)', (_layout, mobile) => {
        const w = mountRows([
            makeIngredient({id: 1, food: {id: 1, name: 'Stock', recipe: {id: 5}, url: 'https://example.test/stock'}}),
            makeIngredient({id: 2, food: {id: 2, name: 'Miso', url: 'https://example.test/miso'}}),
            makeIngredient({id: 3, food: {id: 3, name: 'Salt'}}),
        ], {mobile})

        const links = w.findAll('a[href]')
        expect(links.map(a => [a.text(), a.attributes('href'), a.attributes('target')])).toEqual([
            ['Stock', '/recipe/5', undefined],
            ['Miso', 'https://example.test/miso', '_blank'],
        ])
    })

    it.each(layouts)('ticks the line off and on again when its row is clicked (%s)', async (_layout, mobile) => {
        const ingredient = reactive(makeIngredient())
        const w = mountRows([ingredient], {mobile})
        const box = () => w.get('input[type="checkbox"]').element as HTMLInputElement
        expect(box().checked).toBe(false)

        await rows(w, mobile)[0].trigger('click')
        expect(ingredient.checked).toBe(true)
        expect(box().checked).toBe(true)

        await rows(w, mobile)[0].trigger('click')
        expect(ingredient.checked).toBe(false)
        expect(box().checked).toBe(false)
    })

    // jsdom sets the box after the click has been handled, so a row that also took the click would not show in the ticked state here
    it('ticks a line from its checkbox on a phone, keeping the click away from the row', async () => {
        const ingredient = reactive(makeIngredient())
        const w = mountRows([ingredient], {mobile: true})
        const reachedRow = vi.fn()
        rows(w, true)[0].element.addEventListener('click', reachedRow)

        await w.get('input[type="checkbox"]').trigger('click')

        expect(ingredient.checked).toBe(true)
        expect(reachedRow).not.toHaveBeenCalled()
    })
})

describe('IngredientsTable substitute pick without usable session storage', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        sessionStorage.clear()
    })

    const food = {id: 77, availableSubstitutes: [{id: 2, name: 'Alpha'}, {id: 3, name: 'Beta'}], substituteOnhand: true}
    const shown = (ing: any) => mountTable([ing]).find('.text-body-small.text-medium-emphasis').text()

    afterEach(() => vi.restoreAllMocks())

    it('picks afresh when the stored picks cannot be read', () => {
        sessionStorage.setItem('ingredientsTable.substitutePick', '{not json')
        vi.spyOn(Math, 'random').mockReturnValue(0.99)
        expect(shown(makeIngredient({food}))).toContain('Beta')
        expect(JSON.parse(sessionStorage.getItem('ingredientsTable.substitutePick')!)).toEqual({77: 3})
    })

    it('still shows a pick when it cannot be stored', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
        vi.spyOn(Math, 'random').mockReturnValue(0.99)
        expect(shown(makeIngredient({food}))).toContain('Beta')
    })

    it('shows the first substitute of a food without an id, and stores nothing', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.99)
        expect(shown(makeIngredient({food: {...food, id: undefined}}))).toContain('Alpha')
        expect(sessionStorage.getItem('ingredientsTable.substitutePick')).toBeNull()
    })
})
