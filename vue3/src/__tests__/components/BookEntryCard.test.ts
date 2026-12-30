import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { makeRecipeOverview } from '../factories'

// onMounted fetches the full recipe (for the ingredients table); stub the API so
// the fetch resolves with a known recipe, and stub the ingredient builder so we can
// assert the built list reaches the table without exercising its internals.
const { retrieveMock, buildIngredientsMock } = vi.hoisted(() => ({
    retrieveMock: vi.fn(),
    buildIngredientsMock: vi.fn((..._args: any[]) => [{ id: 1, food: { name: 'flour' } }]),
}))
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/openapi')>()),
    ApiApi: class {
        apiRecipeRetrieve = retrieveMock
    },
}))

vi.mock('@/utils/model_utils', () => ({
    getRecipeIngredients: (...args: any[]) => buildIngredientsMock(...args),
}))

const { addErrorMock } = vi.hoisted(() => ({ addErrorMock: vi.fn() }))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({ addError: addErrorMock, addMessage: vi.fn(), addPreparedMessage: vi.fn() }),
}))

import BookEntryCard from '@/components/display/BookEntryCard.vue'
import { ErrorMessageType } from '@/stores/MessageStore'
import {createTestRouter} from '@/__tests__/testRouter'

function mountBookEntryCard() {
    setActivePinia(createPinia())
    const i18n = createI18n({
        legacy: false, locale: 'en',
        messages: { en: { Open: 'Open' } },
        missingWarn: false, fallbackWarn: false,
    })
    const router = createTestRouter([{ path: '/recipe/:id', name: 'RecipeViewPage', component: { template: '<div/>' } }])
    return mount(BookEntryCard, {
        props: { recipeOverview: makeRecipeOverview({ id: 42, description: 'A tasty dish' }) },
        global: {
            plugins: [createPinia(), i18n, router],
            stubs: {
                RecipeCard: { name: 'RecipeCard', props: ['recipe', 'disableLink', 'showMenu', 'height'], template: '<div class="stub-recipe-card"/>' },
                IngredientsTable: { name: 'IngredientsTable', props: ['modelValue', 'showNotes'], template: '<div class="stub-ingredients-table"/>' },
            },
        },
    })
}

describe('BookEntryCard (D08 — reuses RecipeCard for the display)', () => {
    it('renders RecipeCard as the display with navigation and context menu disabled', () => {
        retrieveMock.mockResolvedValue({ id: 42, steps: [] })
        const w = mountBookEntryCard()
        const card = w.findComponent({ name: 'RecipeCard' })
        expect(card.exists()).toBe(true)
        expect(card.props('disableLink')).toBe(true)
        expect(card.props('showMenu')).toBe(false)
        expect(card.props('recipe')).toMatchObject({ id: 42 })
    })

    it('lists the ingredients without their notes', () => {
        retrieveMock.mockResolvedValue({ id: 42, steps: [] })
        const w = mountBookEntryCard()
        expect(w.findComponent({ name: 'IngredientsTable' }).props('showNotes')).toBe(false)
    })

    it('provides an "Open" button as the sole navigation', () => {
        retrieveMock.mockResolvedValue({ id: 42, steps: [] })
        const w = mountBookEntryCard()
        const openLink = w.findAll('a').find(a => a.text().includes('Open'))
        expect(openLink).toBeTruthy()
        expect(openLink!.attributes('href')).toContain('/recipe/42')
    })

    it('fetches the recipe and passes the built ingredients to the table', async () => {
        retrieveMock.mockResolvedValue({ id: 42, steps: [] })
        const w = mountBookEntryCard()
        await flushPromises()
        expect(retrieveMock).toHaveBeenCalledWith({ id: 42 })
        expect(buildIngredientsMock).toHaveBeenCalled()
        // built from the fetched recipe, with its step headers
        expect(buildIngredientsMock).toHaveBeenLastCalledWith({ id: 42, steps: [] }, expect.any(Function), { showStepHeaders: true })
        expect(w.findComponent({ name: 'IngredientsTable' }).props('modelValue'))
            .toEqual([{ id: 1, food: { name: 'flour' } }])
    })

    it('reports a recipe that cannot be loaded, and stops loading', async () => {
        const failure = new Error('gone')
        retrieveMock.mockRejectedValue(failure)
        const w = mountBookEntryCard()
        await flushPromises()

        expect(addErrorMock).toHaveBeenCalledWith(ErrorMessageType.FETCH_ERROR, failure)
        expect(w.find('.v-card').classes()).not.toContain('v-card--loading')
    })
})
