import {afterEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {makeMealPlan, makeRecipeOverview} from '@/__tests__/factories'

vi.mock('vue-router', () => ({
    useRouter: () => ({push: vi.fn(), resolve: (loc: any) => ({href: `/recipe/${loc.params.id}` + (loc.query ? `?servings=${loc.query.servings}` : '')})}),
    useRoute: () => ({query: {}}),
}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

import MealPlanCalendarItem from '@/components/display/MealPlanCalendarItem.vue'
import {useMealPlanStore} from '@/stores/MealPlanStore'

describe('MealPlanCalendarItem', () => {
    let wrapper: ReturnType<typeof mount> | undefined

    afterEach(() => wrapper?.unmount())

    function mountItem(plan = makeMealPlan({id: 4, recipe: makeRecipeOverview({id: 7, name: 'Daiquiri'})}), gaps?: string[], detailedItems = true) {
        const pinia = createPinia()
        setActivePinia(pinia)
        if (gaps) useMealPlanStore().prepGaps = new Map([[plan.id!, gaps]])
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {PrepNotPlanned: 'Not planned: {names}', MissingFoods: 'Missing: {names}', OpenRecipe: 'Open recipe {name}'}}, missingWarn: false, fallbackWarn: false})
        wrapper = mount(MealPlanCalendarItem, {
            props: {value: {originalItem: {mealPlan: plan}, id: String(plan.id), classes: []} as any, itemHeight: '40px', itemTop: '0px', detailedItems},
            global: {plugins: [pinia, i18n], stubs: {ModelEditDialog: true, RecipeImage: true, VMenu: {template: '<div class="menu-stub"><slot /></div>'}}},
        })
        return wrapper
    }

    it('shows a warning that names the food a dish is missing, though every sub-recipe is planned', async () => {
        const plan = makeMealPlan({id: 4, recipe: makeRecipeOverview({id: 7, name: 'Daiquiri'})})
        const w = mountItem(plan)
        useMealPlanStore().missingFoods = new Map([[4, ['Anchovy', 'Zucchini']]])
        await w.vm.$nextTick()

        expect(w.find('[data-test="calendar-prep-gap"]').attributes('aria-label')).toBe('Missing: Anchovy, Zucchini')
    })

    it('shows a warning that names what is not planned for the dish', () => {
        const w = mountItem(undefined, ['Simple syrup', 'Lime cordial'])

        const warning = w.find('[data-test="calendar-prep-gap"]')
        expect(warning.exists()).toBe(true)
        expect(warning.element.tagName).toBe('BUTTON')  // pressing it shows the words, which a phone cannot hover for
        expect(warning.attributes('aria-label')).toBe('Not planned: Simple syrup, Lime cordial')
        expect(w.find('[data-test="prep-gap-text"]').text()).toBe('Not planned: Simple syrup, Lime cordial')
    })

    it('puts the warning in the card\'s bottom right corner, before the cart and the book', () => {
        const w = mountItem(makeMealPlan({id: 4, shopping: true, recipe: makeRecipeOverview({id: 7, name: 'Daiquiri'})}), ['Simple syrup'])

        const corner = w.find('.calendar-corner-right')
        expect(Array.from(corner.element.children).map(c => c.getAttribute('data-test'))).toEqual(['calendar-prep-gap', 'calendar-cart', 'calendar-entry-recipe'])
        expect(corner.find('[data-test="calendar-prep-gap"]').exists()).toBe(true)
        const html = corner.html()
        expect(html.indexOf('calendar-prep-gap')).toBeLessThan(html.indexOf('calendar-cart'))
        expect(html.indexOf('calendar-cart')).toBeLessThan(html.indexOf('calendar-entry-recipe'))
        expect(w.find('.title-wrap [data-test="calendar-prep-gap"]').exists()).toBe(false)
    })

    it('leaves room in a one-row title for the warning as well as the cart and the book', () => {
        const w = mountItem(makeMealPlan({id: 4, shopping: true, recipe: makeRecipeOverview({id: 7, name: 'Daiquiri'})}), ['Simple syrup'], false)

        expect(w.find('.title-wrap').classes()).toContain('title-wrap-compact-all')
        expect(w.find('.title-wrap').classes().filter(c => c.startsWith('title-wrap-compact'))).toEqual(['title-wrap-compact-all'])
    })

    it('shows no warning when everything is planned', () => {
        const w = mountItem()

        expect(w.find('[data-test="calendar-prep-gap"]').exists()).toBe(false)
    })

    it('keeps the shopping cart where it was', () => {
        const w = mountItem(makeMealPlan({id: 4, shopping: true, recipe: makeRecipeOverview({id: 7, name: 'Daiquiri'})}), ['Simple syrup'])

        expect(w.find('.fa-shopping-cart').exists()).toBe(true)
        expect(w.find('[data-test="calendar-prep-gap"]').exists()).toBe(true)
    })

    describe('the recipe button and the shopping cart', () => {
        const planned = (extra: Record<string, unknown> = {}) => makeMealPlan({id: 4, servings: 4, recipe: makeRecipeOverview({id: 7, name: 'Daiquiri'}), ...extra})

        it('has a book button that opens the recipe in a new tab, at the planned servings', () => {
            const w = mountItem(planned())
            const link = w.find('[data-test="calendar-entry-recipe"]')

            expect(link.attributes('href')).toBe('/recipe/7?servings=4')
            expect(link.attributes('target')).toBe('_blank')
            expect(link.attributes('aria-label')).toBe('Open recipe Daiquiri')
            expect(w.find('.calendar-corner-right [data-test="calendar-entry-recipe"]').exists()).toBe(true)  // the bottom right of the card
        })

        it('has no book button for an entry without a recipe', () => {
            const w = mountItem(makeMealPlan({id: 5, recipe: undefined, title: 'Leftovers'}))

            expect(w.find('[data-test="calendar-entry-recipe"]').exists()).toBe(false)
        })

        it('pressing the book does not open the entry', async () => {
            const w = mountItem(planned())
            const stop = vi.fn()
            w.element.addEventListener('click', stop)

            await w.find('[data-test="calendar-entry-recipe"]').trigger('click')

            expect(stop).not.toHaveBeenCalled()
        })

        // the cart and the book are one group at the bottom right, the cart to the left of the book
        it('shows the shopping cart gray and in the size of the text, left of the book at the bottom right', () => {
            const w = mountItem(planned({shopping: true}))
            const cart = w.find('.calendar-corner-right [data-test="calendar-cart"]')

            expect(cart.exists()).toBe(true)
            expect(cart.classes()).toContain('text-medium-emphasis')
            expect(cart.classes()).not.toContain('fa-xs')
            const html = w.find('.calendar-corner-right').html()
            expect(html.indexOf('calendar-cart')).toBeLessThan(html.indexOf('calendar-entry-recipe'))
        })

        it('keeps it there on a one-row card too, and the title leaves room for both', () => {
            const w = mountItem(planned({shopping: true}), undefined, false)

            expect(w.find('.calendar-corner-right [data-test="calendar-cart"]').exists()).toBe(true)
            expect(w.find('.title-wrap').classes()).toContain('title-wrap-compact-both')
            expect(w.find('.title-wrap').classes().filter(c => c.startsWith('title-wrap-compact'))).toEqual(['title-wrap-compact-both'])
        })

        it.each([
            ['a one-row card with only the book leaves room for one', planned(), false, ['title-wrap-compact']],
            ['a card with a bottom row leaves none', planned({shopping: true}), true, []],
            ['a one-row card without a recipe leaves none', makeMealPlan({id: 4, shopping: true, recipe: undefined, title: 'Leftovers'}), false, []],
        ])('%s', (_name, plan, detailed, expected) => {
            const w = mountItem(plan, undefined, detailed)

            expect(w.find('.title-wrap').classes().filter(c => c.startsWith('title-wrap-compact'))).toEqual(expected)
        })

        it('has no cart when the entry has no shopping list', () => {
            expect(mountItem(planned()).find('[data-test="calendar-cart"]').exists()).toBe(false)
        })
    })
})
