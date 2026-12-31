/**
 * Regression coverage for CosmeticSettings.
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'
import {ref} from 'vue'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeRecipeOverview, makeUserPreference} from '@/__tests__/factories'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {useMessageStore} from '@/stores/MessageStore'

// CosmeticSettings → LanguageSelect → @/i18n.ts → virtual:locale-coverage
// which is provided by a Vite plugin not loaded in the vitest env. Short-
// circuit by mocking @/i18n so the virtual module is never reached.
vi.mock('@/i18n', () => ({
    SUPPORT_LOCALES: [{code: 'en', label: 'English'}],
    resolveLocale: (c: string) => c,
    localeCoverage: {en: 100},
    LOCALE_MIN_COVERAGE: 0,
}))

vi.mock('vue-router', async (imp) => ({...(await imp<any>()), useRoute: () => ({query: {}})}))
vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_k: string, d: any) => ref(d)}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
vi.mock('vuetify', async (imp) => ({...(await imp<typeof import('vuetify')>()), useTheme: () => ({change: vi.fn()})}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

import CosmeticSettings from '@/components/settings/CosmeticSettings.vue'

function mountSettings() {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference() as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({
        legacy: false, locale: 'en',
        messages: {en: {Appearance: 'Appearance', Theme: 'Theme'}},
        missingWarn: false, fallbackWarn: false,
    })
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
    return mount(CosmeticSettings, {
        global: {
            plugins: [pinia, i18n, router],
            stubs: {
                RecipeCard: {name: 'RecipeCard', props: ['recipe'], template: '<div class="stub-recipe-card"/>'},
                VColorPicker: {template: '<div class="stub-color-picker"/>'},
                LanguageSelect: {template: '<div class="stub-language-select"/>'},
            },
        },
    })
}

describe('CosmeticSettings', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('renders the Appearance expansion panel', () => {
        const w = mountSettings()
        expect(w.html()).toContain('Appearance')
        expect(w.findAll('.v-expansion-panel-title').map(t => t.text())).toEqual(['Appearance', 'Recipe_Display', 'Recipe_Card', 'context_menu'])
    })

    // the settings show a sample card next to the switches, so every badge it can show has to be on the sample
    describe('sample recipe card', () => {
        async function sampleCard(recipe: any) {
            apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [recipe], count: 1})
            const w = mountSettings()
            await flushPromises()
            for (const title of w.findAll('.v-expansion-panel-title')) await title.trigger('click')
            await flushPromises()
            return w.findComponent({name: 'RecipeCard'})
        }

        it('shows the make now badge when the setting is on, whatever the random recipe is', async () => {
            const card = await sampleCard(makeRecipeOverview({makenow: null} as any))
            expect(card.exists()).toBe(true)
            expect((card.props('recipe') as any).makenow).toBe(true)
        })

        // the real message store, first used after the request has failed: it can only be set up inside a component
        it('reports a sample recipe that cannot be fetched', async () => {
            apiMock.apiRecipeList = vi.fn().mockRejectedValue(new Error('offline'))
            const w = mountSettings()
            await flushPromises()
            for (const title of w.findAll('.v-expansion-panel-title')) await title.trigger('click')
            await flushPromises()

            expect(useMessageStore().snackbarQueue).toHaveLength(1)
        })

        it('has plain switch labels, the make now one like the others, no icon of its own', async () => {
            await sampleCard(makeRecipeOverview())
            const w = mountSettings()
            await flushPromises()
            for (const title of w.findAll('.v-expansion-panel-title')) await title.trigger('click')
            await flushPromises()
            const makeNow = w.findAll('.v-switch').find(s => s.text().includes('Show_Make_Now_Badge'))
            expect(makeNow, 'make now switch should exist').toBeTruthy()
            expect(makeNow!.find('.fa-utensils').exists()).toBe(false)
        })

        it('has a switch for the cook time, as the display settings drawer has', async () => {
            await sampleCard(makeRecipeOverview())
            const w = mountSettings()
            await flushPromises()
            for (const title of w.findAll('.v-expansion-panel-title')) await title.trigger('click')
            await flushPromises()
            const cookTime = w.findAll('.v-switch').find(s => s.text().includes('Show_Cook_Time'))
            expect(cookTime, 'cook time switch should exist').toBeTruthy()
            const input = cookTime!.find('input')
            const before = useUserPreferenceStore().deviceSettings.card_show_cook_time
            await input.setValue(!before)
            expect(useUserPreferenceStore().deviceSettings.card_show_cook_time).toBe(!before)
        })

        it('does not change the recipe it was given', async () => {
            const recipe = makeRecipeOverview({makenow: false} as any)
            await sampleCard(recipe)
            expect((recipe as any).makenow).toBe(false)
        })
    })
})

describe('CosmeticSettings changes reach the save', () => {
    let wrapper: any

    beforeEach(() => resetApiMock())
    afterEach(() => wrapper?.unmount())

    async function mountForSave() {
        apiMock.apiRecipeList = vi.fn().mockResolvedValue({results: [], count: 0})
        wrapper = mountSettings()
        await flushPromises()
        const store = useUserPreferenceStore()
        // loading from the server is what gives the Save button something to compare with
        apiMock.apiUserPreferenceList.mockResolvedValue([{...makeUserPreference(), theme: 'CERULEAN', navBgColor: '#ddbf86'}])
        apiMock.apiUnitList.mockResolvedValue({results: []})
        await store.loadUserSettings()
        await flushPromises()
        const saved: any[] = []
        vi.spyOn(store, 'updateUserSettings').mockImplementation(async () => { saved.push({...store.userSettings}) })
        const save = () => wrapper.findAll('button').find((b: any) => b.text() === 'Save')!
        return {store, saved, save}
    }

    const themeSelect = () => wrapper.findAllComponents({name: 'VSelect'}).find((s: any) => s.props('label') === 'Theme')!

    it('shows the stored theme and saves the picked one', async () => {
        const {store, saved, save} = await mountForSave()
        expect(themeSelect().props('modelValue')).toBe('CERULEAN')
        expect(store.userSettingsDirty).toBe(false)
        expect(save().attributes('disabled')).toBeDefined()
        expect((themeSelect().props('items') as any[]).map(i => i.value)).toEqual(['TANDOOR', 'TANDOOR_DARK', 'CERULEAN', 'FLATLY', 'DARKLY', 'SLATE'])

        themeSelect().vm.$emit('update:modelValue', 'DARKLY')
        await flushPromises()
        await save().trigger('click')

        expect(saved.map(s => s.theme)).toEqual(['DARKLY'])
    })

    it('saves the picked navigation colour, and Reset saves it empty', async () => {
        const {saved, save} = await mountForSave()
        const picker = wrapper.findComponent('.stub-color-picker')

        picker.vm.$emit('update:modelValue', '#385f84')
        await flushPromises()
        await save().trigger('click')
        await wrapper.findAll('button').find((b: any) => b.text() === 'Reset')!.trigger('click')
        await save().trigger('click')

        expect(saved.map(s => s.navBgColor)).toEqual(['#385f84', ''])
    })

    it('offers the language picker in the Appearance panel', async () => {
        await mountForSave()

        expect(wrapper.find('.v-expansion-panel-text .stub-language-select').exists()).toBe(true)
    })
})
