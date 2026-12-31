/**
 * Resurrection-guard for the home-settings section-row alignment (UAT item 5).
 *
 * The section rows are a flex card. With `align-center`, the taller rows (a
 * section with a ModelSelect dropdown) vertically-centered the drag-handle and
 * trash, mis-aligning them vs. the simple rows. The fix is `align-start` so the
 * handle/title/trash top-align consistently. This test fails if a rebase reverts
 * the card to `align-center` — caught at the cascade vitest step.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useUserPreferenceStore } from '@/stores/UserPreferenceStore'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia, type PiniaPlugin } from 'pinia'
import { createI18n } from 'vue-i18n'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'

// importOriginal keeps real named exports (e.g. AutomationTypeEnum, reached transitively
// via ModelSelect -> Models.ts -> AutomationList) so the module doesn't blow up on load.
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))
vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return { useStorage: (_k: string, d: any) => ref(d) }
})
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn().mockResolvedValue(undefined) }), onBeforeRouteLeave: vi.fn(), onBeforeRouteUpdate: vi.fn() }))
vi.mock('@vueuse/router', () => ({ useRouteQuery: () => ({ value: false }) }))

const addError = vi.hoisted(() => vi.fn())
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addPreparedMessage: vi.fn()}),
}))

import StartPageSettings from '@/components/settings/StartPageSettings.vue'

function mountSettings() {
    const prePopulate: PiniaPlugin = ({ store }) => {
        if (store.$id === 'user_preference_store') {
            store.initCompleted = true
            store.userSettings = {
                defaultPage: 'HOME',
                startPageSections: [
                    { mode: 'recent', enabled: true, min_recipes: 10 },
                    { mode: 'keyword', enabled: true, min_recipes: 10 },
                    { mode: 'rating', enabled: true, min_recipes: 10 },
                    { mode: 'created_by', enabled: true, min_recipes: 10 },
                ],
            } as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
    return mount(StartPageSettings, {
        global: {
            plugins: [pinia, i18n],
            stubs: {
                // VueDraggable must render its default slot so the section cards exist
                VueDraggable: { template: '<div><slot /></div>' },
                ModelSelect: { template: '<div class="model-select-stub" />' },
            },
        },
    })
}

describe('StartPageSettings — home-settings row alignment (item 5 guard)', () => {
    beforeEach(() => { setActivePinia(createPinia()); resetApiMock(); (apiMock as any).apiUserList = vi.fn().mockResolvedValue([]) })

    it('section rows top-align (align-start), NOT align-center', async () => {
        const wrapper = mountSettings()
        await flushPromises()
        const rows = wrapper.findAll('.section-row')
        expect(rows.length).toBeGreaterThan(0)
        for (const row of rows) {
            expect(row.classes()).toContain('align-start')
            expect(row.classes()).not.toContain('align-center')
        }
        wrapper.unmount()
    })
})

describe('StartPageSettings — reset/delete use ActionConfirmDialog', () => {
    beforeEach(() => { setActivePinia(createPinia()); resetApiMock(); (apiMock as any).apiUserList = vi.fn().mockResolvedValue([]) })

    it('onResetClick asks for confirmation and does not reset when declined', async () => {
        const wrapper = mountSettings()
        await flushPromises()

        const openMock = vi.fn().mockResolvedValue(false)
        ;(wrapper.vm as any).confirmDialogRef = {open: openMock}
        const before = (wrapper.vm as any).localSections.map((s: any) => s.mode)
        await (wrapper.vm as any).onResetClick()

        expect(openMock).toHaveBeenCalled()
        expect((wrapper.vm as any).localSections.map((s: any) => s.mode)).toEqual(before)
        wrapper.unmount()
    })

    it('onResetClick resets to defaults once confirmed', async () => {
        const wrapper = mountSettings()
        await flushPromises()
        // Force a non-default state so the reset is observable regardless of what loadFromStore
        // derived at mount.
        ;(wrapper.vm as any).localSections = []
        ;(wrapper.vm as any).showMealPlan = false
        ;(wrapper.vm as any).confirmDialogRef = {open: vi.fn().mockResolvedValue(true)}

        await (wrapper.vm as any).onResetClick()
        await flushPromises()

        expect((wrapper.vm as any).showMealPlan).toBe(true)
        expect((wrapper.vm as any).localSections.length).toBeGreaterThan(0)
        wrapper.unmount()
    })

    it('removeSection asks for confirmation and does not remove when declined', async () => {
        const wrapper = mountSettings()
        await flushPromises()
        const before = (wrapper.vm as any).localSections.length

        ;(wrapper.vm as any).confirmDialogRef = {open: vi.fn().mockResolvedValue(false)}
        await (wrapper.vm as any).removeSection((wrapper.vm as any).localSections[0]._key)

        expect((wrapper.vm as any).localSections.length).toBe(before)
        wrapper.unmount()
    })

    it('removeSection removes the section once confirmed', async () => {
        const wrapper = mountSettings()
        await flushPromises()
        const before = (wrapper.vm as any).localSections.length
        const key = (wrapper.vm as any).localSections[0]._key

        const openMock = vi.fn().mockResolvedValue(true)
        ;(wrapper.vm as any).confirmDialogRef = {open: openMock}
        await (wrapper.vm as any).removeSection(key)

        expect(openMock).toHaveBeenCalled()
        expect((wrapper.vm as any).localSections.length).toBe(before - 1)
        wrapper.unmount()
    })
})

// Characterization coverage for resolveFilterObjects(), which is being refactored to use
// GenericModel.retrieve(id) (types/Models.ts) instead of hand-rolled reflection
// (`api[`api${MODEL_FOR_MODE[mode]}Retrieve`]`) - locks in the existing resolve-by-id and
// deleted-item-tolerance behavior so the refactor can't silently change it.
describe('StartPageSettings — resolveFilterObjects resolves a section\'s saved filter_id', () => {
    function mountWithSection(section: any) {
        const prePopulate: PiniaPlugin = ({ store }) => {
            if (store.$id === 'user_preference_store') {
                store.initCompleted = true
                store.userSettings = {
                    startPageSections: [{ mode: 'meal_plan', enabled: true }, section],
                    defaultPage: 'HOME',
                } as any
            }
        }
        const pinia = createPinia()
        pinia.use(prePopulate)
        const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false })
        return mount(StartPageSettings, {
            global: {
                plugins: [pinia, i18n],
                stubs: {
                    VueDraggable: { template: '<div><slot /></div>' },
                    ModelSelect: { template: '<div class="model-select-stub" />' },
                },
            },
        })
    }

    beforeEach(() => { setActivePinia(createPinia()); resetApiMock(); (apiMock as any).apiUserList = vi.fn().mockResolvedValue([]) })

    it('populates _filterObj by retrieving the saved filter_id for the section\'s model', async () => {
        (apiMock as any).apiKeywordRetrieve = vi.fn().mockResolvedValue({ id: 7, name: 'Dessert' })
        const wrapper = mountWithSection({ mode: 'keyword', enabled: true, filter_id: 7 })
        await flushPromises()

        expect((apiMock as any).apiKeywordRetrieve).toHaveBeenCalledWith({ id: 7 })
        const section = (wrapper.vm as any).localSections.find((s: any) => s.mode === 'keyword')
        expect(section._filterObj).toEqual({ id: 7, name: 'Dessert' })
        wrapper.unmount()
    })

    it('tolerates a filter_id that no longer exists (deleted item) without throwing', async () => {
        (apiMock as any).apiFoodRetrieve = vi.fn().mockRejectedValue(new Error('404'))
        const wrapper = mountWithSection({ mode: 'food', enabled: true, filter_id: 99 })
        await flushPromises()

        const section = (wrapper.vm as any).localSections.find((s: any) => s.mode === 'food')
        expect(section._filterObj).toBeNull()
        wrapper.unmount()
    })
})

describe('StartPageSettings through its buttons', () => {
    const confirmOpen = vi.fn()
    const ConfirmStub = {name: 'ActionConfirmDialog', methods: {open: (options: any) => confirmOpen(options)}, template: '<div/>'}
    const DraggableStub = {name: 'VueDraggable', props: ['modelValue'], emits: ['update:modelValue'], template: '<div><slot /></div>'}
    const ModelSelectStub = {name: 'ModelSelect', props: ['model', 'modelValue'], emits: ['update:modelValue'], template: '<div class="model-select-stub" />'}
    let wrapper: any
    let store: any
    let update: any
    beforeEach(() => {
        resetApiMock()
        confirmOpen.mockReset()
        addError.mockReset()
        apiMock.apiUserList = vi.fn().mockResolvedValue([])
        apiMock.apiKeywordRetrieve = vi.fn().mockResolvedValue({id: 7, name: 'Dessert'})
    })
    afterEach(() => {
        wrapper?.unmount()
        vi.restoreAllMocks()
    })

    async function mountPage() {
        const pinia = createPinia()
        pinia.use(({store: s}) => {
            if (s.$id === 'user_preference_store') {
                s.initCompleted = true
                s.userSettings = {
                    defaultPage: 'HOME',
                    startPageSections: [
                        {mode: 'meal_plan', enabled: true},
                        {mode: 'recent', enabled: true, min_recipes: 10},
                        {mode: 'keyword', enabled: true, min_recipes: 5, filter_id: 7, randomize: false},
                    ],
                } as any
            }
        })
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        wrapper = mount(StartPageSettings, {
            global: {plugins: [pinia, i18n], stubs: {ActionConfirmDialog: ConfirmStub, VueDraggable: DraggableStub, ModelSelect: ModelSelectStub}},
        })
        await flushPromises()
        store = useUserPreferenceStore(pinia)
        update = vi.spyOn(store, 'updateUserSettings').mockResolvedValue(undefined)
    }

    const button = (name: string) => wrapper.findAll('button').find((b: any) => b.text() === name || b.attributes('aria-label') === name)!
    const titles = () => wrapper.findAll('.section-row .font-weight-medium').map((t: any) => t.text())
    const saveDisabled = () => button('Save').attributes('disabled') !== undefined
    const save = async () => {
        await button('Save').trigger('click')
        await flushPromises()
        return store.userSettings.startPageSections
    }
    const recent = {mode: 'recent', enabled: true, min_recipes: 10}
    const keyword = {mode: 'keyword', enabled: true, min_recipes: 5, filter_id: 7, randomize: false}
    const meal = {mode: 'meal_plan', enabled: true}

    it('can be saved only after a change, and only once per change', async () => {
        await mountPage()
        expect(saveDisabled()).toBe(true)

        await wrapper.get('.v-switch input').setValue(false)
        expect(saveDisabled()).toBe(false)
        await save()

        expect(update).toHaveBeenCalledTimes(1)
        expect(saveDisabled()).toBe(true)
    })

    it('leaves the meal plan out of the saved sections when its switch is turned off', async () => {
        await mountPage()

        await wrapper.get('.v-switch input').setValue(false)

        expect(await save()).toEqual([recent, keyword])
        expect(store.userSettings.defaultPage).toBe('HOME')
    })

    it('saves the picked default page', async () => {
        await mountPage()

        wrapper.findAllComponents({name: 'VSelect'})[0].vm.$emit('update:modelValue', 'PLAN')
        await flushPromises()
        await save()

        expect(store.userSettings.defaultPage).toBe('PLAN')
    })

    it('saves the newly picked filter in place of the stored one', async () => {
        await mountPage()

        wrapper.findComponent(ModelSelectStub).vm.$emit('update:modelValue', {id: 9, name: 'Soup'})
        await flushPromises()

        expect(await save()).toEqual([meal, recent, {...keyword, filter_id: 9}])
    })

    it('appends the chosen section and saves it', async () => {
        await mountPage()
        expect(button('add_section').attributes('disabled')).toBeDefined()

        wrapper.findAllComponents({name: 'VSelect'}).at(-1)!.vm.$emit('update:modelValue', 'food')
        await flushPromises()
        await button('add_section').trigger('click')

        expect(titles()).toEqual(['Recently_Viewed', 'Keyword', 'Food'])
        expect(button('add_section').attributes('disabled')).toBeDefined()
        expect(await save()).toEqual([meal, recent, keyword, {mode: 'food', enabled: true, min_recipes: 0, randomize: true}])
    })

    it('saves the order the sections were dragged into', async () => {
        await mountPage()
        const draggable = wrapper.findComponent(DraggableStub)

        draggable.vm.$emit('update:modelValue', [...draggable.props('modelValue')].reverse())
        await flushPromises()

        expect(titles()).toEqual(['Keyword', 'Recently_Viewed'])
        expect(await save()).toEqual([meal, keyword, recent])
    })

    it('deletes the section of the pressed button once confirmed, and keeps it when declined', async () => {
        await mountPage()
        const remove = () => wrapper.findAll('.section-row [aria-label="Delete"]')

        confirmOpen.mockResolvedValue(false)
        await remove()[0].trigger('click')
        await flushPromises()
        expect(titles()).toEqual(['Recently_Viewed', 'Keyword'])

        confirmOpen.mockResolvedValue(true)
        await remove()[1].trigger('click')
        await flushPromises()
        expect(titles()).toEqual(['Recently_Viewed'])
        expect(confirmOpen).toHaveBeenCalledTimes(2)
    })

    it('keeps the sections and the meal plan switch when Reset is declined', async () => {
        await mountPage()
        await wrapper.get('.v-switch input').setValue(false)
        confirmOpen.mockResolvedValue(false)

        await button('Reset').trigger('click')
        await flushPromises()

        expect(confirmOpen).toHaveBeenCalledTimes(1)
        expect(confirmOpen.mock.calls[0][0]).toMatchObject({message: 'confirm_reset_sections'})
        expect(titles()).toEqual(['Recently_Viewed', 'Keyword'])
        expect((wrapper.get('.v-switch input').element as HTMLInputElement).checked).toBe(false)
    })

    it('restores the default sections and the meal plan when Reset is confirmed', async () => {
        await mountPage()
        await wrapper.get('.v-switch input').setValue(false)
        confirmOpen.mockResolvedValue(true)

        await button('Reset').trigger('click')
        await flushPromises()

        expect((await save()).map((s: any) => [s.mode, s.min_recipes])).toEqual([
            ['meal_plan', undefined], ['recent', 10], ['new', 10], ['keyword', 10], ['random', 0],
            ['created_by', 10], ['rating', 10], ['keyword', 25], ['random', 25],
        ])
    })

    it('reports a save that throws and stays saveable', async () => {
        await mountPage()
        const failure = new Error('offline')
        update.mockRejectedValue(failure)

        await wrapper.get('.v-switch input').setValue(false)
        await save()

        expect(addError.mock.calls).toEqual([['UPDATE_ERROR', failure]])
        expect(saveDisabled()).toBe(false)
    })
})
