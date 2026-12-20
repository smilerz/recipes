import {describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {makeMealPlan, makeRecipeOverview} from '@/__tests__/factories'

vi.mock('vue-router', () => ({
    useRouter: () => ({push: vi.fn(), resolve: (loc: any) => ({href: `/recipe/${loc.params.id}`})}),
    useRoute: () => ({query: {}}),
}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

import MealPlanCalendarItem from '@/components/display/MealPlanCalendarItem.vue'

describe('MealPlanCalendarItem title', () => {
    it('shows the title the user gave an entry that also has a recipe, not the recipe name', () => {
        const pinia = createPinia()
        setActivePinia(pinia)
        const plan = makeMealPlan({id: 4, title: 'Birthday dinner', recipe: makeRecipeOverview({id: 7, name: 'Daiquiri'})})
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const w = mount(MealPlanCalendarItem, {
            props: {value: {originalItem: {mealPlan: plan}, id: '4', classes: []} as any, itemHeight: '40px', itemTop: '0px', detailedItems: true},
            global: {plugins: [pinia, i18n], stubs: {ModelEditDialog: true, RecipeImage: true, VMenu: {template: '<div><slot /></div>'}}},
        })

        expect(w.text()).toContain('Birthday dinner')
        expect(w.text()).not.toContain('Daiquiri')
    })
})
