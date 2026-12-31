/**
 * The space editor: what each tab changes on the space, and who may change the AI settings.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {defineComponent} from 'vue'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeSpace, makeUser, makeUserPreference} from '@/__tests__/factories'
import {createTestRouter} from '@/__tests__/testRouter'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError: vi.fn(), addMessage: vi.fn(), addPreparedMessage: vi.fn()}),
}))

import SpaceEditor from '@/components/model_editors/SpaceEditor.vue'

const EditorBaseStub = defineComponent({
    emits: ['save'],
    template: '<div><button class="save" @click="$emit(\'save\')" /><slot name="toolbar" /><slot name="body" /></div>',
})

const mounted: {unmount: () => void}[] = []

async function mountEditor({space = {}, superuser = false, hosted = false, item = true} = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const preferences = useUserPreferenceStore()
    preferences.userSettings = makeUserPreference({user: makeUser({isSuperuser: superuser})}) as any
    preferences.serverSettings = {...preferences.serverSettings, hosted}
    const wrapper = mount(SpaceEditor, {
        props: item ? {item: makeSpace({id: 4, name: 'Home', ...space})} : {},
        global: {
            plugins: [pinia, createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), createTestRouter()],
            stubs: {
                ModelEditorBase: EditorBaseStub, UserFileField: true, SpaceLimitsInfo: true,
                ModelSelect: {name: 'ModelSelect', props: ['model', 'modelValue'], template: '<div/>'},
            },
        },
    })
    mounted.push(wrapper)
    await flushPromises()
    return wrapper
}

type Wrapper = Awaited<ReturnType<typeof mountEditor>>

async function openTab(w: Wrapper, name: string) {
    await w.findAll('.v-tab').find(t => t.text() === name)!.trigger('click')
    await flushPromises()
    return w.get('.v-window-item--active')
}

beforeEach(() => resetApiMock())
afterEach(() => mounted.splice(0).forEach(w => w.unmount()))

describe('SpaceEditor', () => {
    it('saves the name and message typed on the first tab', async () => {
        const w = await mountEditor()
        apiMock.apiSpaceUpdate!.mockImplementation(async ({space}: any) => space)

        await w.get('.v-window-item--active input').setValue('Cabin')
        await w.get('.v-window-item--active textarea:not([readonly])').setValue('Closed Sunday')
        await w.get('.save').trigger('click')
        await flushPromises()

        expect(apiMock.apiSpaceUpdate!.mock.calls).toEqual([[{id: 4, space: expect.objectContaining({name: 'Cabin', message: 'Closed Sunday'})}]])
    })

    it('shows the limits of an existing space only', async () => {
        expect((await mountEditor()).find('space-limits-info-stub').exists()).toBe(true)
        expect((await mountEditor({item: false})).find('space-limits-info-stub').exists()).toBe(false)
    })

    it('takes the navigation colour away again with Reset', async () => {
        const w = await mountEditor({space: {navBgColor: '#b98766'}})
        const tab = await openTab(w, 'Cosmetic')

        await tab.findAll('.v-btn').find(b => b.text() === 'Reset')!.trigger('click')

        expect((w.vm as any).editingObj.navBgColor).toBe('')
    })

    it.each([[false, 'SettingsOnlySuperuser', 'AISettingsHostedHelp'], [true, 'AISettingsHostedHelp', 'SettingsOnlySuperuser']])
    ('explains the AI settings (hosted: %s)', async (hosted, shown, other) => {
        const tab = await openTab(await mountEditor({hosted}), 'AI')

        expect(tab.text()).toContain(shown)
        expect(tab.text()).not.toContain(other)
    })

    it('shows the AI settings only while AI is enabled', async () => {
        const w = await mountEditor({superuser: true, space: {aiEnabled: false}})
        const tab = await openTab(w, 'AI')
        expect(tab.findComponent({name: 'ModelSelect'}).exists()).toBe(false)

        await tab.get('input[type="checkbox"]').setValue(true)
        await flushPromises()

        expect(w.findComponent({name: 'ModelSelect'}).props('model')).toBe('AiProvider')
        expect(w.findAllComponents({name: 'VNumberInput'}).map(i => i.props('label'))).toEqual(['MonthlyCredits', 'AiCreditsBalance'])
    })

    it.each([[false, true], [true, false]])('superuser %s: the AI switch and credits are locked %s', async (superuser, locked) => {
        const w = await mountEditor({superuser, space: {aiEnabled: true}})
        const tab = await openTab(w, 'AI')

        expect((tab.get('input[type="checkbox"]').element as HTMLInputElement).disabled).toBe(locked)
        const credits = w.findAllComponents({name: 'VNumberInput'}).map(i => (i.find('input').element as HTMLInputElement).disabled)
        expect(credits).toEqual([locked, locked])
    })
})
