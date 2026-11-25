import {afterEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {makeMealPlan, makeRecipeOverview} from '@/__tests__/factories'

vi.mock('vue-router', () => ({useRouter: () => ({push: vi.fn()}), useRoute: () => ({query: {}})}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

import MealPlanCalendarItem from '@/components/display/MealPlanCalendarItem.vue'
import {useMealPlanStore} from '@/stores/MealPlanStore'

describe('MealPlanCalendarItem', () => {
    let wrapper: ReturnType<typeof mount> | undefined

    afterEach(() => wrapper?.unmount())

    function mountItem(plan = makeMealPlan({id: 4, recipe: makeRecipeOverview({id: 7, name: 'Daiquiri'})}), gaps?: string[]) {
        const pinia = createPinia()
        setActivePinia(pinia)
        if (gaps) useMealPlanStore().prepGaps = new Map([[plan.id!, gaps]])
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {PrepNotPlanned: 'Not planned: {names}'}}, missingWarn: false, fallbackWarn: false})
        wrapper = mount(MealPlanCalendarItem, {
            props: {value: {originalItem: {mealPlan: plan}, id: String(plan.id), classes: []} as any, itemHeight: '40px', itemTop: '0px'},
            global: {plugins: [pinia, i18n], stubs: {ModelEditDialog: true, RecipeImage: true}},
        })
        return wrapper
    }

    it('shows a warning that names what is not planned for the dish', () => {
        const w = mountItem(undefined, ['Simple syrup', 'Lime cordial'])

        const warning = w.find('[data-test="calendar-prep-gap"]')
        expect(warning.exists()).toBe(true)
        expect(warning.attributes('title')).toBe('Not planned: Simple syrup, Lime cordial')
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
})
