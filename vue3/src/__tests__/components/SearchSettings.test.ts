/** Search settings: the list and pick list search has its own threshold, apart from the recipe search's. */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('vue-router', () => ({useRouter: () => ({push: vi.fn()}), onBeforeRouteLeave: vi.fn(), onBeforeRouteUpdate: vi.fn()}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))
// the message store can only be created inside a component's setup, and this screen first uses it in a callback
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addPreparedMessage: vi.fn(), addError: vi.fn()})}))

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
        const mock = apiMock as Record<string, any>
        for (const name of ['apiSearchPreferenceList', 'apiSearchFieldsList', 'apiSearchPreferencePartialUpdate']) mock[name] = vi.fn();
        ;(apiMock as any).apiSearchPreferenceList.mockResolvedValue([prefs()])
        ;(apiMock as any).apiSearchFieldsList.mockResolvedValue([{id: 1, name: 'Name', field: 'name'}])
        ;(apiMock as any).apiSearchPreferencePartialUpdate.mockImplementation((r: any) => Promise.resolve(r.patchedSearchPreference))
    })

    it('has its own threshold, next to its own checkbox', async () => {
        const w = await mountSettings()
        expect(w.get('[data-test="list-threshold"] input').element).toHaveProperty('value', '0.40')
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
