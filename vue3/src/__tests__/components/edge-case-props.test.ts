import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, type PiniaPlugin } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { useUserPreferenceStore } from '@/stores/UserPreferenceStore'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import type { Component } from 'vue'

import {
    makeMinimalFood,
    makeEdgeCaseFood,
    makeMinimalRecipe,
    makeEdgeCaseRecipe,
    makeMinimalRecipeOverview,
    makeEdgeCaseRecipeOverview,
    makeMinimalShoppingListEntry,
    makeEdgeCaseShoppingListEntry,
    makeMinimalMealPlan,
    makeEdgeCaseMealPlan,
    makeMinimalStep,
    makeEdgeCaseStep,
    makeMinimalIngredient,
    makeEdgeCaseIngredient,
    makeMinimalSpace,
    makeMinimalUserPreference,
    makeMinimalRecipeBook,
    makeEdgeCaseRecipeBook,
    makeMinimalKeyword,
    makeEdgeCaseKeyword,
    makeMinimalUnit,
    makeEdgeCaseUnit,
    makeMinimalSupermarket,
    makeEdgeCaseSupermarket,
    makeMinimalCookLog,
    makeEdgeCaseCookLog,
    makeMinimalShoppingListRecipe,
    makeMinimalFoodShopping,
    makeEdgeCaseFoodShopping,
} from '@/__tests__/factories.generated'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
        useClipboard: () => ({ copy: vi.fn(), copied: ref(false) }),
        useWakeLock: () => ({ request: vi.fn(), release: vi.fn() }),
        useUrlSearchParams: () => ({}),
    }
})

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({ value: false }),
}))

vi.mock('@/utils/cookie', () => ({
    getCookie: () => 'test-csrf-token',
}))

vi.mock('@/types/Models', async () => {
    const actual = await vi.importActual<any>('@/types/Models')
    return {
        ...actual,
        getGenericModelFromString: () => ({
            model: { name: 'Food', localizationKey: 'Food', isMerge: true, disableCreate: false },
            list: vi.fn().mockResolvedValue({ results: [], count: 0 }),
            retrieve: vi.fn().mockResolvedValue(makeMinimalFood()),
            getLabel: (obj: any) => obj?.name ?? '',
            getTableHeaders: () => [],
        }),
    }
})

import ShoppingLineItem from '@/components/display/ShoppingLineItem.vue'
import RecipeCard from '@/components/display/RecipeCard.vue'
import RecipeImage from '@/components/display/RecipeImage.vue'
import KeywordsBar from '@/components/display/KeywordsBar.vue'
import PrivateRecipeBadge from '@/components/display/PrivateRecipeBadge.vue'
import PluralName from '@/components/display/PluralName.vue'
import ScalableNumber from '@/components/display/ScalableNumber.vue'
import Timer from '@/components/display/Timer.vue'
import StepView from '@/components/display/StepView.vue'
import IngredientsTable from '@/components/display/IngredientsTable.vue'

function createTestApp() {
    const prePopulate: PiniaPlugin = ({ store }) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeMinimalUserPreference() as any
            store.activeSpace = makeMinimalSpace() as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)

    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/', name: 'StartPage', component: { template: '<div/>' } },
            { path: '/recipe/:id', name: 'RecipeViewPage', component: { template: '<div/>' } },
            { path: '/edit/:model/:id?', name: 'ModelEditPage', component: { template: '<div/>' } },
        ],
    })

    return { pinia, i18n, router }
}

function edgeMount(component: Component, props: Record<string, any> = {}, extraStubs: Record<string, any> = {}) {
    const { pinia, i18n, router } = createTestApp()
    return mount(component, {
        props,
        global: {
            plugins: [pinia, i18n, router],
            stubs: {
                ShoppingLineItemDialog: { template: '<div/>' },
                ShoppingListsBar: { template: '<div/>' },
                RecipeContextMenu: { template: '<div/>' },
                RecipeImage: { template: '<div/>' },
                IngredientsTableRow: { template: '<div/>' },
                Instructions: { template: '<div/>' },
                StepsOverview: { template: '<div/>' },
                KeywordsBar: { template: '<div/>' },
                KeywordsComponent: { template: '<div/>' },
                AddToShoppingDialog: { template: '<div/>' },
                RecipeShareDialog: { template: '<div/>' },
                NumberScalerDialog: { template: '<div/>' },
                PropertyView: { template: '<div/>' },
                ExternalRecipeViewer: { template: '<div/>' },
                RecipeActivity: { template: '<div/>' },
                PrivateRecipeBadge: { template: '<div/>' },
                ModelSelect: { template: '<div/>' },
                RecipeScalingDialog: { template: '<div/>' },
                AiActionButton: { template: '<div/>' },
                ...extraStubs,
            },
        },
    })
}

// a RecipeCard with every optional badge switched on, so that a missing badge is down to the recipe and not to a setting
async function mountCard(recipe: any) {
    const w = edgeMount(RecipeCard, { recipe }, { RecipeImage: { template: '<div><slot name="overlay"/></div>' } })
    Object.assign(useUserPreferenceStore((w.vm as any).$pinia).deviceSettings, {
        card_showRating: true, card_show_cook_time: true, card_showMakeNowBadge: true, card_showLastCooked: true, card_showNewBadge: true,
    })
    await flushPromises()
    return w
}

describe('Edge case props — minimal data', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeMinimalRecipe())
        if (!document.querySelector('base')) {
            const base = document.createElement('base')
            base.href = 'http://localhost:8000/'
            document.head.appendChild(base)
        }
    })

    it('ShoppingLineItem with minimal food entries', async () => {
        const food = makeMinimalFoodShopping()
        const w = edgeMount(ShoppingLineItem, {
            shoppingListFood: { food, entries: new Map() },
        })
        await flushPromises()
        expect(w.text()).toContain('Test name')
        expect(w.find('.shopping-qty-col').text()).toBe('')
    })

    it('ShoppingLineItem with edge case food entries', async () => {
        const food = makeEdgeCaseFoodShopping()
        const entry = makeEdgeCaseShoppingListEntry()
        const entries = new Map([[1, entry]])
        const w = edgeMount(ShoppingLineItem, {
            shoppingListFood: { food, entries },
        })
        await flushPromises()
        // an unchecked entry of amount 0: a line to check off, without any amount
        expect(w.find('.v-list-item').attributes('id')).toBe('id_sli_0_')
        expect(w.findAll('.shopping-amount-row')).toHaveLength(0)
        expect(w.find('[aria-label="Done"] .fa-check').exists()).toBe(true)
        expect(w.find('.shopping-qty-col').text()).toBe('')
        expect(w.find('.btn-success').exists()).toBe(true)
        expect(w.find('[data-test="add-pantry-chip"]').exists()).toBe(false)
    })

    it('RecipeCard with minimal recipe', async () => {
        const w = await mountCard(makeMinimalRecipeOverview())
        expect(w.text()).toContain('Test name')
        expect(w.find('a').attributes('href')).toBe('/recipe/1')
        expect(w.find('.recipe-card-cooktime').exists()).toBe(false)
        expect(w.find('.recipe-card-makenow-badge').exists()).toBe(false)
        expect(w.find('.recipe-card-new-badge').exists()).toBe(false)
    })

    it('RecipeCard with edge case recipe', async () => {
        const w = await mountCard(makeEdgeCaseRecipeOverview())
        expect(w.find('p').text()).toBe('')
        expect(w.find('a').attributes('href')).toBe('/recipe/0')
        expect(w.find('.recipe-card-rating').exists()).toBe(false)
        expect(w.find('.recipe-card-cooktime').exists()).toBe(false)
        expect(w.find('.recipe-card-makenow-badge').exists()).toBe(false)
        expect(w.find('.recipe-card-last-cooked').exists()).toBe(false)
    })

    it('RecipeImage with minimal recipe', () => {
        const w = edgeMount(RecipeImage, { recipe: makeMinimalRecipeOverview() })
        // image is '' here, which counts as present (only null/undefined give the placeholder); the server sends null, never ''
        expect(w.find('.crop-image').attributes('aria-label')).toBe('ViewFullImage')
        expect(w.findComponent({ name: 'VImg' }).exists()).toBe(false)
    })

    it('KeywordsBar with minimal recipe', () => {
        const w = edgeMount(KeywordsBar, { keywords: makeMinimalRecipeOverview().keywords })
        expect(w.find('div').exists()).toBe(true)
        expect(w.findAll('.v-chip')).toHaveLength(0)
    })

    it('PrivateRecipeBadge with no users', () => {
        const w = edgeMount(PrivateRecipeBadge, { users: [] })
        expect(w.find('.fa-lock').exists()).toBe(true)
        expect(w.text()).toBe('Private_Recipe')
        expect(w.findAll('.v-chip')).toHaveLength(0)
    })

    it('PluralName with edge case values', () => {
        const w = edgeMount(PluralName, { singular: '', plural: '', amount: 0 })
        expect(w.text()).toBe('')
        expect(w.find('.step__plural-name').classes()).not.toContain('step__plural-name--changed')

        // and with words to choose from: the scaled amount picks the plural, and says it changed
        const scaled = edgeMount(PluralName, {singular: 'egg', plural: 'eggs', amount: 1, factor: 2})
        expect(scaled.text()).toBe('eggs')
        expect(scaled.find('.step__plural-name').classes()).toContain('step__plural-name--changed')
        expect(edgeMount(PluralName, {singular: 'egg', plural: 'eggs', amount: 1}).text()).toBe('egg')
        expect(edgeMount(PluralName, {singular: 'egg', plural: 'eggs', amount: 1, factor: 2, noAmount: true}).text()).toBe('egg')
    })

    it('ScalableNumber with zero', () => {
        const w = edgeMount(ScalableNumber, { number: 0, factor: 0 })
        expect(w.text()).toBe('0')
        expect(w.find('span').classes()).toContain('step__scalable-num_scaled_down')

        const doubled = edgeMount(ScalableNumber, {number: 3, factor: 2})
        expect(doubled.text()).toBe('6')
        expect(doubled.find('span').classes()).toContain('step__scalable-num_scaled_up')
        expect(edgeMount(ScalableNumber, {number: 3, factor: 1}).find('span').classes()).toContain('step__scalable-num_scaled_false')
    })

    it('Timer with zero seconds', () => {
        const w = edgeMount(Timer, { seconds: 0 })
        expect(w.find('.v-alert-title').text()).toBe('00:00:00')
        expect(w.find('.v-alert').classes()).toContain('text-warning')
        expect(w.findComponent({ name: 'VProgressLinear' }).props('modelValue')).toBe(100)
    })

    it('StepView with minimal step', () => {
        const w = edgeMount(StepView, {
            modelValue: makeMinimalStep(),
            ingredientFactor: 1,
        })
        expect(w.find('.v-card-title').text()).toBe('Step 1')
        expect(w.findAll('button')).toHaveLength(0)
        expect(w.findComponent(IngredientsTable).exists()).toBe(false)
    })

    it('StepView with edge case step', () => {
        const w = edgeMount(StepView, {
            modelValue: makeEdgeCaseStep(),
            ingredientFactor: 0,
        })
        // nothing to show or check off: only the numbered title
        expect(w.find('.v-card-title').text()).toBe('Step 1')
        expect(w.findAll('button')).toHaveLength(0)
        expect(w.find('.v-card-text').exists()).toBe(false)
    })
})

describe('Edge case props — edge case data', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiRecipeRetrieve.mockResolvedValue(makeEdgeCaseRecipe())
        if (!document.querySelector('base')) {
            const base = document.createElement('base')
            base.href = 'http://localhost:8000/'
            document.head.appendChild(base)
        }
    })

    it('RecipeImage with edge case recipe (null image)', () => {
        const w = edgeMount(RecipeImage, { recipe: makeEdgeCaseRecipeOverview() })
        expect(w.findComponent({ name: 'VImg' }).props('src')).toContain('recipe_no_image')
        expect(w.find('.crop-image').exists()).toBe(false)
    })

    it('KeywordsBar with edge case recipe (null keywords)', () => {
        const w = edgeMount(KeywordsBar, { keywords: null })
        expect(w.find('div').exists()).toBe(false)
        expect(w.findAll('.v-chip')).toHaveLength(0)
    })
})

describe('Timer beyond the edge', () => {
    it('counts down, takes a minute more, and goes back to its time when stopped', async () => {
        vi.useFakeTimers()
        try {
            const w = edgeMount(Timer, {seconds: 90})
            const shown = () => w.find('.v-alert-title').text()
            const press = async (icon: string) => w.findAll('button').find(b => b.find(icon).exists())!.trigger('click')

            await vi.advanceTimersByTimeAsync(2000)
            expect(shown()).toBe('00:01:28')
            await press('.fa-plus')
            expect(shown()).toBe('00:02:28')
            await press('.fa-pause')
            await vi.advanceTimersByTimeAsync(2000)
            expect(shown()).toBe('00:02:28')
            await press('.fa-stop')
            expect(shown()).toBe('00:01:30')
            expect(w.emitted('stop')).toHaveLength(1)
            w.unmount()
        } finally {
            vi.useRealTimers()
        }
    })
})
