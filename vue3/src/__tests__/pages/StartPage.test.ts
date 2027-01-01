import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, type PiniaPlugin } from 'pinia'
import { createI18n } from 'vue-i18n'
import { createRouter, createMemoryHistory } from 'vue-router'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { mountPage } from '@/__tests__/pages/page-mount-helper'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({ value: false }),
}))

// the real store calls useI18n() while it is created, which only works inside a component's setup
const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError}),
}))

import StartPage from '@/pages/StartPage.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

describe('StartPage', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('calls apiRecipeList on mount', async () => {
        apiMock.apiRecipeList.mockResolvedValue({ results: [], count: 0 })
        mountPage(StartPage)
        await flushPromises()
        expect(apiMock.apiRecipeList).toHaveBeenCalledWith({ pageSize: 1 })
    })

    it('shows empty state when no recipes exist', async () => {
        apiMock.apiRecipeList.mockResolvedValue({ results: [], count: 0 })
        const wrapper = mountPage(StartPage)
        await flushPromises()
        expect(wrapper.text()).toContain('search_no_recipes')
    })

    it('says the load failed instead of showing a blank page, and Retry asks again', async () => {
        const failure = new Error('offline')
        apiMock.apiRecipeList.mockRejectedValueOnce(failure).mockResolvedValue({ results: [], count: 0 })
        const wrapper = mountPage(StartPage)
        await flushPromises()

        expect(wrapper.find('.state-block--error').exists()).toBe(true)
        expect(addError).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, failure)

        await wrapper.get('[data-test="error-state-retry"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiRecipeList).toHaveBeenCalledTimes(2)
        expect(wrapper.find('.state-block--error').exists()).toBe(false)
        expect(wrapper.text()).toContain('search_no_recipes')
    })

    it('shows recipe scrollers when recipes exist', async () => {
        apiMock.apiRecipeList.mockResolvedValue({ results: [{}], count: 15 })
        const wrapper = mountPage(StartPage)
        await flushPromises()
        expect(wrapper.text()).not.toContain('search_no_recipes')
        expect(wrapper.findAll('.stub-horizontal-recipe-scroller').length).toBeGreaterThan(0)
    })

    // Each Random section keeps its own stored seed; the default layout has two Random
    // sections, which would show identical recipes if they shared one.
    it('gives each Random section its own seed key', async () => {
        apiMock.apiRecipeList.mockResolvedValue({ results: [{}], count: 30 })
        const wrapper = mountPage(StartPage)
        await flushPromises()
        const keys = wrapper.findAll('.stub-horizontal-recipe-scroller')
            .filter(w => w.attributes('mode') === 'random')
            .map(w => w.attributes('seed-key'))
        expect(keys).toHaveLength(2)
        expect(keys[0]).toBeTruthy()
        expect(new Set(keys).size).toBe(2)
    })

    it('shows random scroller even with few recipes', async () => {
        apiMock.apiRecipeList.mockResolvedValue({ results: [{}], count: 5 })
        const wrapper = mountPage(StartPage)
        await flushPromises()
        expect(wrapper.findAll('.stub-horizontal-recipe-scroller').length).toBe(1)
    })
})

// The legacy `start_showMealPlan` device-setting migration forces the meal_plan section off
// whenever it sees the stale flag, even if the user has ALREADY saved real startPageSections
// (e.g. via the new Start Page Settings UI moments earlier, re-enabling meal_plan themselves).
// It should only apply when the user has never saved real sections at all.
describe('legacy start_showMealPlan migration', () => {
    function mountWithPrefs(userSettings: any, deviceSettings: any) {
        const prePopulate: PiniaPlugin = ({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.userSettings = userSettings
                store.deviceSettings = { ...store.deviceSettings, ...deviceSettings }
            }
        }
        const pinia = createPinia()
        pinia.use(prePopulate)
        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        const router = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/', name: 'StartPage', component: { template: '<div/>' } },
                { path: '/search', name: 'SearchPage', component: { template: '<div/>' } },
                { path: '/edit/:model/:id?', name: 'ModelEditPage', component: { template: '<div/>' } },
                { path: '/import', name: 'RecipeImportPage', component: { template: '<div/>' } },
            ],
        })
        return mount(StartPage, {
            global: {
                plugins: [pinia, i18n, router],
                stubs: {
                    HorizontalRecipeScroller: { template: '<div class="stub-horizontal-recipe-scroller"/>' },
                    HorizontalMealPlanWindow: { template: '<div class="stub-horizontal-meal-plan-window"/>' },
                },
            },
        })
    }

    beforeEach(() => {
        resetApiMock()
        apiMock.apiRecipeList.mockResolvedValue({ results: [{}], count: 5 })
    })

    it('does not override a real, already-saved meal_plan choice', async () => {
        apiMock.apiUserPreferencePartialUpdate.mockResolvedValue({})
        const wrapper = mountWithPrefs(
            { user: { id: 1 }, startPageSections: [{ mode: 'meal_plan', enabled: true }, { mode: 'recent', enabled: true, min_recipes: 10 }] },
            { start_showMealPlan: false },
        )
        await flushPromises()

        expect((wrapper.vm as any).sections.find((s: any) => s.mode === 'meal_plan').enabled).toBe(true)
        expect(apiMock.apiUserPreferencePartialUpdate).not.toHaveBeenCalled()
    })

    it('shows the meal_plan section with the meal plan window, not with a recipe scroller', async () => {
        const wrapper = mountWithPrefs({ user: { id: 1 }, startPageSections: [{ mode: 'meal_plan', enabled: true }] }, {})
        await flushPromises()

        expect(wrapper.findAll('.stub-horizontal-meal-plan-window')).toHaveLength(1)
        expect(wrapper.find('.stub-horizontal-recipe-scroller').exists()).toBe(false)
    })

    it('still applies the migration when no real sections have ever been saved', async () => {
        apiMock.apiUserPreferencePartialUpdate.mockImplementation((params: any) => Promise.resolve(params.patchedUserPreference))
        const wrapper = mountWithPrefs(
            { user: { id: 1 }, startPageSections: undefined },
            { start_showMealPlan: false },
        )
        await flushPromises()

        expect((wrapper.vm as any).sections.find((s: any) => s.mode === 'meal_plan').enabled).toBe(false)
        expect(apiMock.apiUserPreferencePartialUpdate).toHaveBeenCalled()
    })
})
