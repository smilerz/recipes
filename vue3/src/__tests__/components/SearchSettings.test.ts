/** Search settings: the list and pick list search has its own threshold, apart from the recipe search's. */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('vue-router', () => ({useRouter: () => ({push: vi.fn()}), onBeforeRouteLeave: vi.fn(), onBeforeRouteUpdate: vi.fn()}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))
const {addError, addPreparedMessage} = vi.hoisted(() => ({addError: vi.fn(), addPreparedMessage: vi.fn()}))
// the message store can only be created inside a component's setup, and this screen first uses it in a callback
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addPreparedMessage, addError})}))

import SearchSettings from '@/components/settings/SearchSettings.vue'

const prefs = () => ({search: 'plain', lookup: true, lookupThreshold: 0.4, trigramThreshold: 0.2, unaccent: [], icontains: [], istartswith: [], trigram: [], fulltext: []})

async function mountSettings() {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') store.userSettings = {user: {id: 1}} as any
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const w = mount(SearchSettings, {global: {plugins: [pinia, i18n], stubs: {ModelSelect: true, SettingsSectionHeader: true, SettingsSaveBar: true}}})
    await flushPromises()
    return w
}

describe('SearchSettings list search', () => {
    beforeEach(() => {
        resetApiMock()
        addError.mockClear()
        addPreparedMessage.mockClear()
        const mock = apiMock as Record<string, any>
        for (const name of ['apiSearchPreferenceList', 'apiSearchFieldsList', 'apiSearchPreferencePartialUpdate']) mock[name] = vi.fn();
        ;(apiMock as any).apiSearchPreferenceList.mockResolvedValue([prefs()])
        ;(apiMock as any).apiSearchFieldsList.mockResolvedValue([{id: 1, name: 'Name', field: 'name'}])
        ;(apiMock as any).apiSearchPreferencePartialUpdate.mockImplementation((r: any) => Promise.resolve(r.patchedSearchPreference))
    })

    it('has its own threshold, next to its own checkbox', async () => {
        const w = await mountSettings()
        expect(w.get('[data-test="list-threshold"] input').element).toHaveProperty('value', '0.40')
        ;(w.vm as any).searchPreferences.lookupThreshold = 0.73
        await flushPromises()
        expect(w.get('[data-test="list-threshold"] input').element).toHaveProperty('value', '0.73')
        // and what is typed there is what gets saved
        await w.get('[data-test="list-threshold"] input').setValue('0.55')
        await flushPromises()
        expect((w.vm as any).searchPreferences.lookupThreshold).toBe(0.55)
        ;(w.vm as any).searchPreferences.lookup = false
        await flushPromises()
        expect(w.get('[data-test="list-threshold"] input').attributes('disabled')).toBeDefined()
        w.unmount()
    })

    it('sets that threshold with the fuzzy preset', async () => {
        const w = await mountSettings()
        ;(w.vm as any).applyFuzzyPreset()
        await flushPromises()
        expect((apiMock as any).apiSearchPreferencePartialUpdate.mock.calls[0]![0].patchedSearchPreference.lookupThreshold).toBe(0.2)
        w.unmount()
    })
})

describe('SearchSettings presets and saving', () => {
    const NAME = {id: 1, name: 'Name', field: 'name'}
    const INGREDIENTS = {id: 2, name: 'Ingredients', field: 'steps__ingredients'}
    const patch = () => (apiMock as any).apiSearchPreferencePartialUpdate

    beforeEach(() => {
        resetApiMock()
        addError.mockClear()
        addPreparedMessage.mockClear()
        const mock = apiMock as Record<string, any>
        mock.apiSearchPreferenceList = vi.fn().mockResolvedValue([prefs()])
        mock.apiSearchFieldsList = vi.fn().mockResolvedValue([NAME, INGREDIENTS])
        mock.apiSearchPreferencePartialUpdate = vi.fn((r: any) => Promise.resolve(r.patchedSearchPreference))
    })

    it('saves the precise preset for the signed in user: names by their start and part, ingredients by full text', async () => {
        // nothing loaded is already what the preset sets, so each thing it changes shows
        ;(apiMock as any).apiSearchPreferenceList.mockResolvedValue([{...prefs(), lookup: false, trigramThreshold: 0.5, unaccent: [NAME], trigram: [NAME]}])
        const w = await mountSettings()

        await w.findAll('button').filter(b => b.text() === 'Apply')[1]!.trigger('click')
        await flushPromises()

        expect(patch().mock.calls[0]![0]).toEqual({user: 1, patchedSearchPreference: {
            search: 'websearch', lookup: true, lookupThreshold: 0.2, trigramThreshold: 0.2,
            unaccent: [], icontains: [NAME], istartswith: [NAME], fulltext: [INGREDIENTS], trigram: [],
        }})
        w.unmount()
    })

    it.each([
        ['the fuzzy preset without a Name field', [INGREDIENTS], 'applyFuzzyPreset'],
        ['the precise preset without a Name field', [INGREDIENTS], 'applyPrecisePreset'],
        ['the precise preset without an Ingredients field', [NAME], 'applyPrecisePreset'],
    ])('saves nothing for %s', async (_case, fields, preset) => {
        ;(apiMock as any).apiSearchFieldsList.mockResolvedValue(fields)
        const w = await mountSettings()

        ;(w.vm as any)[preset]()
        await flushPromises()

        expect(patch()).not.toHaveBeenCalled()
        expect((w.vm as any).searchPreferences.search).toBe('plain')
        w.unmount()
    })

    it('reports search fields that could not be loaded as a loading error', async () => {
        const failure = new Error('down')
        ;(apiMock as any).apiSearchFieldsList.mockRejectedValue(failure)
        const w = await mountSettings()

        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
        w.unmount()
    })

    it('has one form, not a form inside a form', async () => {
        const w = await mountSettings()

        expect(w.findAll('form')).toHaveLength(1)
        w.unmount()
    })

    it('reports a failed save, keeps the change marked as unsaved and stops loading', async () => {
        const failure = new Error('boom')
        patch().mockRejectedValue(failure)
        const w = await mountSettings()
        ;(w.vm as any).searchPreferences.lookupThreshold = 0.7

        ;(w.vm as any).updateSearchSettings()
        await flushPromises()

        expect(addError).toHaveBeenCalledWith('UPDATE_ERROR', failure)
        expect((w.vm as any).searchChanged).toBe(true)
        expect((w.vm as any).loading).toBe(false)
        expect(addPreparedMessage).not.toHaveBeenCalled()
        w.unmount()
    })
})
