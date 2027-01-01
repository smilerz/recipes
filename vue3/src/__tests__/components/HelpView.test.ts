/**
 * The help page: every section shows the same links, to the same places, and nothing on it is a key that en.json lacks.
 * Regression coverage for moving its text into en.json; that the text is no longer written into the template is hard_coded_text.test.ts.
 */
import {describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createMemoryHistory, createRouter} from 'vue-router'
import en from '@/locales/en.json'
import HelpView from '@/components/display/HelpView.vue'

// @/i18n.ts reads virtual:locale-coverage, which only the Vite build has
vi.mock('@/i18n', () => ({localeCoverage: {de: {fe: 90, be: 80}, nb_NO: {fe: 10, be: 5}}, LOCALE_MIN_COVERAGE: 50}))

const PAGES = ['UserSpaceSettings', 'SpaceSettings', 'SpaceMemberSettings', 'SearchPage', 'RecipeImportPage', 'BooksPage', 'ShoppingListPage', 'ShoppingSettings', 'MealPlanPage']
const routes = [
    {path: '/', component: {template: '<div/>'}},
    ...PAGES.map(name => ({path: `/${name}`, name, component: {template: '<div/>'}})),
    {path: '/list/:model', name: 'ModelListPage', component: {template: '<div/>'}},
    {path: '/edit/:model', name: 'ModelEditPage', component: {template: '<div/>'}},
]

const WEBSITE = [['https://tandoor.dev', 'Website'], ['https://github.com/TandoorRecipes/recipes', 'GitHub']]
const SUPPORT = [['https://docs.tandoor.dev/contribute/contribute/', 'Contribute'], ['https://github.com/sponsors/vabene1111', 'Sponsor']]
const LINKS: Record<string, string[][]> = {
    start: [...WEBSITE, ...SUPPORT],
    space: [['/UserSpaceSettings', en.YourSpaces], ['/SpaceSettings', en.SpaceSettings], ['/SpaceMemberSettings', en.Invites]],
    recipes: [['/edit/Recipe', en.Create], ['/SearchPage', en.Search]],
    import: [['/RecipeImportPage', en.Import]],
    ai: [['/list/AiProvider', en.AiProvider], ['/list/AiLog', en.AiLog], ['/SpaceSettings', en.SpaceSettings], ['/RecipeImportPage', en.Import]],
    unit: [['/list/Unit', en.Unit], ['/list/UnitConversion', en.Conversion]],
    food: [['/list/Food', en.Food]],
    hierarchy: [],
    keyword: [['/list/Keyword', en.Keyword]],
    recipe_structure: [],
    properties: [['/list/PropertyType', en.Property]],
    recipe_search: [['/SearchPage', en.Search]],
    search_filter: [],
    books: [['/BooksPage', en.Books]],
    shopping: [['/ShoppingListPage', en.Shopping], ['/ShoppingSettings', en.Settings]],
    meal_plan: [['/MealPlanPage', en.Meal_Plan], ['/list/MealType', en.Meal_Type]],
    translations: [['https://translate.tandoor.dev', en.help_translate], ['https://translate.tandoor.dev', 'Weblate']],
}

async function mountSection(section: string, hosted = false) {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.serverSettings = {hosted} as any
            store.activeSpace = {demo: false} as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const missing: string[] = []
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en}, missing: (_locale, key) => { missing.push(key) }})
    const router = createRouter({history: createMemoryHistory(), routes})
    const wrapper = mount(HelpView, {props: {defaultSection: section}, global: {plugins: [pinia, i18n, router]}})
    await flushPromises()
    const page = wrapper.get('.v-window-item--active')
    // the table of languages has a link per language; those are counted apart
    const links = page.findAll('a[href]').map(a => [a.attributes('href')!, a.text()]).filter(([href]) => !href!.includes('/projects/'))
    return {page, links, missing}
}

describe.each([false, true])('HelpView, hosted: %s', (hosted) => {
    it.each(Object.keys(LINKS))('%s has its links and no missing key', async (section) => {
        const {page, links, missing} = await mountSection(section, hosted)

        expect(links).toEqual(section === 'start' && hosted ? WEBSITE : LINKS[section])
        expect(missing).toEqual([])
        expect(page.text().length).toBeGreaterThan(20)
    })
})

describe('HelpView translations', () => {
    it('links every language to its page on Weblate, named for that language', async () => {
        const {page} = await mountSection('translations')
        const rows = page.findAll('tbody tr')

        expect(rows.length).toBeGreaterThan(0)
        for (const row of rows) {
            const link = row.get('a')
            expect(link.attributes('href')).toMatch(/^https:\/\/translate\.tandoor\.dev\/projects\/tandoor\/-\/\w+\/$/)
            expect(link.attributes('aria-label')).toContain(row.get('td span').text())
        }
    })

    it('reads as one sentence around its link', async () => {
        const {page} = await mountSection('translations')

        expect(page.get('p').text()).toMatch(/^Tandoor is translated by volunteers using\s+Weblate\.\s+Languages with at least \d+% frontend translation are available in the language picker\.$/)
    })
})
