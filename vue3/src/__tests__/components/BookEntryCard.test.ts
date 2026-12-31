import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { makeFood, makeIngredient, makeRecipe, makeRecipeOverview, makeStep } from '../factories'

// onMounted fetches the full recipe (for the ingredients table); stub the API so
// the fetch resolves with a known recipe. The card, the table and the ingredient
// builder are the real ones, so the assertions are about what the reader sees.
const { retrieveMock } = vi.hoisted(() => ({ retrieveMock: vi.fn() }))
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/openapi')>()),
    ApiApi: class {
        apiRecipeRetrieve = retrieveMock
    },
}))

const { addErrorMock } = vi.hoisted(() => ({ addErrorMock: vi.fn() }))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({ addError: addErrorMock, addMessage: vi.fn(), addPreparedMessage: vi.fn() }),
}))

import BookEntryCard from '@/components/display/BookEntryCard.vue'
import { ErrorMessageType } from '@/stores/MessageStore'
import {createTestRouter} from '@/__tests__/testRouter'

const fetched = makeRecipe({
    id: 42,
    steps: [
        makeStep({ id: 1, name: 'Dough', showAsHeader: true, ingredients: [makeIngredient({ id: 1, food: makeFood({ name: 'flour', fullName: 'flour' }), note: 'sifted twice' })] }),
        makeStep({ id: 2, name: 'Filling', showAsHeader: true, ingredients: [makeIngredient({ id: 2, food: makeFood({ id: 2, name: 'apples', fullName: 'apples' }) })] }),
    ],
})

function mountBookEntryCard() {
    const pinia = createPinia()
    setActivePinia(pinia)
    const i18n = createI18n({
        legacy: false, locale: 'en',
        messages: { en: { Open: 'Open' } },
        missingWarn: false, fallbackWarn: false,
    })
    const router = createTestRouter([{ path: '/recipe/:id', name: 'RecipeViewPage', component: { template: '<div/>' } }])
    return mount(BookEntryCard, {
        props: { recipeOverview: makeRecipeOverview({ id: 42, name: 'Apple Pie', description: 'A tasty dish' }) },
        global: {
            plugins: [pinia, i18n, router],
            stubs: {
                RecipeContextMenu: { name: 'RecipeContextMenu', template: '<div class="stub-context-menu"/>' },
                RecipeImage: { template: '<div><slot name="overlay"/></div>' },
                KeywordsBar: true,
            },
        },
    })
}

describe('BookEntryCard (D08 — reuses RecipeCard for the display)', () => {
    it('shows the recipe as a card that neither links anywhere nor has a context menu', () => {
        retrieveMock.mockResolvedValue(fetched)
        const w = mountBookEntryCard()
        expect(w.text()).toContain('Apple Pie')
        expect(w.text()).toContain('A tasty dish')
        expect(w.find('.stub-context-menu').exists()).toBe(false)
        // the Open button is the only link on the whole card
        expect(w.findAll('a')).toHaveLength(1)
    })

    it('lists the ingredients without their notes', async () => {
        retrieveMock.mockResolvedValue(fetched)
        const w = mountBookEntryCard()
        await flushPromises()
        expect(w.text()).toContain('flour')
        expect(w.text()).not.toContain('sifted twice')
        expect(w.find('.fa-comment').exists()).toBe(false)
    })

    it('provides an "Open" button as the sole navigation', () => {
        retrieveMock.mockResolvedValue(fetched)
        const w = mountBookEntryCard()
        const openLink = w.findAll('a').find(a => a.text().includes('Open'))
        expect(openLink).toBeTruthy()
        expect(openLink!.attributes('href')).toContain('/recipe/42')
    })

    it('fetches the recipe and lists its ingredients under their step headers', async () => {
        retrieveMock.mockResolvedValue(fetched)
        const w = mountBookEntryCard()
        await flushPromises()
        expect(retrieveMock).toHaveBeenCalledWith({ id: 42 })
        const text = w.text()
        for (const shown of ['Dough', 'flour', 'Filling', 'apples']) expect(text).toContain(shown)
        expect(text.indexOf('Dough')).toBeLessThan(text.indexOf('flour'))
        expect(text.indexOf('flour')).toBeLessThan(text.indexOf('Filling'))
        expect(text.indexOf('Filling')).toBeLessThan(text.indexOf('apples'))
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
