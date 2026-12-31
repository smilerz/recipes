/**
 * Freezer-aware shelf-life defaults (Part 1 of the pantry-expiration plan): FoodEditor gains two
 * new shelf-life rows (Freezer, Opened) alongside the existing Pantry/Fridge row, each backed by
 * its own value+period picker mirroring shelfLifeDays' existing pattern, plus quick-select preset
 * chips so a food doesn't need pre-configured defaults for fast entry.
 */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeFood} from '@/__tests__/factories'

vi.mock('@/openapi', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/openapi')>()
    return {
        ...actual,
        ApiApi: class {constructor() { return apiMock }},
    }
})

vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vue-i18n')>()),
    useI18n: () => ({t: (key: string) => key}),
}))

// FoodEditor -> HierarchyEditor -> HelpView -> @/i18n.ts -> virtual:locale-coverage, a plugin only
// registered in vite.config.ts (not vitest.config.ts). Break the circuit the same way
// HierarchyEditor.test.ts does — mock @/i18n so the virtual module is never reached.
vi.mock('@/i18n', () => ({
    SUPPORT_LOCALES: [{code: 'en', label: 'English'}],
    resolveLocale: (c: string) => c,
    localeCoverage: {en: 100},
    LOCALE_MIN_COVERAGE: 0,
}))

vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: vi.fn().mockResolvedValue(undefined)}),
}))

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({value: false}),
}))

vi.mock('@vueuse/core', async (importOriginal) => {
    const {ref} = await import('vue')
    return {
        ...(await importOriginal<typeof import('@vueuse/core')>()),
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

import FoodEditor from '@/components/model_editors/FoodEditor.vue'
import ModelEditorBase from '@/components/model_editors/ModelEditorBase.vue'
import {EXPIRY_PRESET_DAYS} from '@/utils/pantry_utils'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'

function mountEditor(item: any, extraStubs: Record<string, any> = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)

    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(FoodEditor, {
        props: {item},
        global: {
            plugins: [pinia, i18n],
            stubs: {
                ModelSelect: {template: '<div class="stub-model-select"/>'},
                UserFileField: {template: '<div class="stub-user-file-field"/>'},
                PropertiesEditor: {template: '<div class="stub-properties-editor"/>'},
                HierarchyEditor: {template: '<div class="stub-hierarchy-editor"/>'},
                FdcSearchDialog: {template: '<div class="stub-fdc-dialog"/>'},
                ModelEditDialog: {name: 'ModelEditDialog', template: '<div class="stub-model-edit-dialog"/>'},
                ModelEditorBase: {template: '<div><slot name="toolbar" /><slot name="body"><slot /></slot></div>'},
                ...extraStubs,
            },
        },
    })
}

describe('FoodEditor - freezer-aware shelf-life defaults', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('renders three shelf-life rows (Pantry/Fridge, Freezer, Opened)', async () => {
        const item = makeFood({id: 5, name: 'Chicken Breast', shelfLifeDays: 2})
        const w = mountEditor(item)
        await flushPromises()

        expect((w.vm as any).shelfLifeValue).toBe(2)
        expect((w.vm as any).shelfLifeFrozenValue).toBe(null)
        expect((w.vm as any).shelfLifeOpenedValue).toBe(null)
        // on screen: the Unopened field holds the stored days, and Frozen and Opened are offered but not ticked
        const unopened = w.findAllComponents({name: 'VNumberInput'}).find(f => f.props('label') === 'Unopened')!
        expect((unopened.find('input').element as HTMLInputElement).value).toBe('2')
        const boxes = w.findAllComponents({name: 'VCheckbox'}).filter(c => ['Frozen', 'Opened'].includes(c.props('label') as string))
        expect(boxes.map(c => [c.props('label'), (c.find('input').element as HTMLInputElement).checked])).toEqual([['Frozen', false], ['Opened', false]])

        w.unmount()
    })

    it('initializes the Freezer and Opened pickers from existing days on load', async () => {
        const item = makeFood({id: 5, name: 'Chicken Breast', shelfLifeDaysFrozen: 180, shelfLifeDaysOpened: 3})
        const w = mountEditor(item)
        await flushPromises()

        expect((w.vm as any).shelfLifeFrozenValue).toBe(6)
        expect((w.vm as any).shelfLifeFrozenPeriod).toBe('month')
        expect((w.vm as any).shelfLifeOpenedValue).toBe(3)
        expect((w.vm as any).shelfLifeOpenedPeriod).toBe('day')
        // and that is what the fields show: 180 days frozen reads as 6 months
        const shown = (label: string) => (w.findAllComponents({name: 'VNumberInput'}).find(f => f.props('label') === label)!.find('input').element as HTMLInputElement).value
        expect(shown('Frozen')).toBe('6')
        expect(shown('Opened')).toBe('3')

        w.unmount()
    })

    it('stores what is typed into the Frozen row after ticking it', async () => {
        const w = mountEditor(makeFood({id: 5, name: 'Chicken Breast'}))
        await flushPromises()
        await w.findAllComponents({name: 'VCheckbox'}).find(c => c.props('label') === 'Frozen')!.find('input').setValue(true)

        const field = w.findAllComponents({name: 'VNumberInput'}).find(f => f.props('label') === 'Frozen')!
        field.vm.$emit('update:modelValue', 6)
        w.findAllComponents({name: 'VSelect'}).filter(s => s.props('label') === 'Period')[1]!.vm.$emit('update:modelValue', 'month')
        await flushPromises()

        expect((w.vm as any).editingObj.shelfLifeDaysFrozen).toBe(180)
        w.unmount()
    })

    it('writes picker changes back to shelfLifeDaysFrozen / shelfLifeDaysOpened', async () => {
        const item = makeFood({id: 5, name: 'Chicken Breast'})
        const w = mountEditor(item)
        await flushPromises()

        ;(w.vm as any).shelfLifeFrozenValue = 6
        ;(w.vm as any).shelfLifeFrozenPeriod = 'month'
        ;(w.vm as any).shelfLifeOpenedValue = 3
        ;(w.vm as any).shelfLifeOpenedPeriod = 'day'
        await flushPromises()

        expect((w.vm as any).editingObj.shelfLifeDaysFrozen).toBe(180)
        expect((w.vm as any).editingObj.shelfLifeDaysOpened).toBe(3)

        w.unmount()
    })

    // #19/chips->dialog: the busy/crowded preset chip rows became a single "Presets" button +
    // ExpiryPresetDialog per row. Frozen uses the dialog's own default (USDA-style freezer-category
    // guidance, e.g. "Poultry: 9 months") by omitting the `presets` prop; Unopened/Opened have no
    // such category guidance and pass the generic day-based preset list explicitly.
    it('renders one ExpiryPresetDialog per visible row — Frozen uses the dialog default, Unopened/Opened pass generic presets', async () => {
        // frozen+opened both need an existing value so their opt-in rows are visible (#16/18)
        const item = makeFood({id: 5, name: 'Chicken Breast', shelfLifeDaysFrozen: 180, shelfLifeDaysOpened: 3})
        const w = mountEditor(item)
        await flushPromises()

        const dialogs = w.findAllComponents({name: 'ExpiryPresetDialog'})
        expect(dialogs.length).toBe(3)

        const frozenDialog = dialogs.find(d => d.props('title') === 'Frozen')
        expect(frozenDialog!.props('presets')).toBeUndefined()

        const unopenedDialog = dialogs.find(d => d.props('title') === 'Unopened')
        const openedDialog = dialogs.find(d => d.props('title') === 'Opened')
        expect(unopenedDialog!.props('presets')).toBeTruthy()
        expect(openedDialog!.props('presets')).toBeTruthy()
        for (const dialog of [unopenedDialog!, openedDialog!]) {
            expect((dialog.props('presets') as {days: number}[]).map(p => p.days)).toEqual(EXPIRY_PRESET_DAYS)
        }

        w.unmount()
    })

    it('selecting a Frozen preset fills the Freezer row value+period', async () => {
        const item = makeFood({id: 5, name: 'Chicken Breast'})
        const w = mountEditor(item)
        await flushPromises()

        // user checks the opt-in Frozen box first (#16/18) — the row/dialog aren't rendered until then
        ;(w.vm as any).frozenEnabled = true
        await flushPromises()

        const frozenDialog = w.findAllComponents({name: 'ExpiryPresetDialog'}).find(d => d.props('title') === 'Frozen')
        expect(frozenDialog).toBeTruthy()
        frozenDialog!.vm.$emit('select', 180)
        await flushPromises()

        expect((w.vm as any).shelfLifeFrozenValue).toBe(6)
        expect((w.vm as any).shelfLifeFrozenPeriod).toBe('month')
        expect((w.vm as any).editingObj.shelfLifeDaysFrozen).toBe(180)

        w.unmount()
    })
})

describe('FoodEditor - Frozen/Opened opt-in toggles (#16/18)', () => {
    beforeEach(() => {
        resetApiMock()
    })

    it('both toggles start unchecked, and the rows are not rendered, for a food with no existing values', async () => {
        const item = makeFood({id: 5, name: 'Chicken Breast'})
        const w = mountEditor(item)
        await flushPromises()

        expect((w.vm as any).frozenEnabled).toBe(false)
        expect((w.vm as any).openedEnabled).toBe(false)
        // only Unopened's ExpiryPresetDialog renders — Frozen/Opened's are hidden with their rows
        expect(w.findAllComponents({name: 'ExpiryPresetDialog'}).length).toBe(1)

        w.unmount()
    })

    it('a toggle starts checked when the food already has a value, so existing data is never hidden', async () => {
        const item = makeFood({id: 5, name: 'Chicken Breast', shelfLifeDaysFrozen: 180, shelfLifeDaysOpened: 3})
        const w = mountEditor(item)
        await flushPromises()

        expect((w.vm as any).frozenEnabled).toBe(true)
        expect((w.vm as any).openedEnabled).toBe(true)

        w.unmount()
    })

    it('unchecking Frozen clears shelfLifeDaysFrozen', async () => {
        const item = makeFood({id: 5, name: 'Chicken Breast', shelfLifeDaysFrozen: 180})
        const w = mountEditor(item)
        await flushPromises()
        expect((w.vm as any).editingObj.shelfLifeDaysFrozen).toBe(180)

        ;(w.vm as any).frozenEnabled = false
        await flushPromises()

        expect((w.vm as any).shelfLifeFrozenValue).toBe(null)
        expect((w.vm as any).editingObj.shelfLifeDaysFrozen).toBe(null)

        w.unmount()
    })

    it('unchecking Opened clears shelfLifeDaysOpened, independently of Frozen', async () => {
        const item = makeFood({id: 5, name: 'Chicken Breast', shelfLifeDaysFrozen: 180, shelfLifeDaysOpened: 3})
        const w = mountEditor(item)
        await flushPromises()

        ;(w.vm as any).openedEnabled = false
        await flushPromises()

        expect((w.vm as any).editingObj.shelfLifeDaysOpened).toBe(null)
        // Frozen untouched — the two toggles are independent (#16/18: a food can need both)
        expect((w.vm as any).frozenEnabled).toBe(true)
        expect((w.vm as any).editingObj.shelfLifeDaysFrozen).toBe(180)

        w.unmount()
    })
})

// Direct substitutes lived only on Miscellaneous, away from the two substitute flags on Hierarchy,
// so people setting up substitutes there never found them. Both tabs now edit the same list.
describe('FoodEditor - direct substitutes on both tabs', () => {
    const SubstitutesStub = {
        name: 'ModelSelect',
        props: ['model', 'label', 'modelValue'],
        emits: ['update:modelValue'],
        template: '<div class="stub-model-select" :data-label="label"/>',
    }

    beforeEach(() => {
        resetApiMock()
    })

    async function openTab(w: ReturnType<typeof mountEditor>, tab: string) {
        ;(w.vm as any).tab = tab
        await flushPromises()
    }

    function substituteFields(w: ReturnType<typeof mountEditor>) {
        return w.findAllComponents({name: 'ModelSelect'}).filter(c => c.props('label') === 'Substitutes')
    }

    it.each(['hierarchy', 'misc'])('shows the Substitutes field on the %s tab', async (tab) => {
        const w = mountEditor(makeFood({id: 5, name: 'Butter'}), {ModelSelect: SubstitutesStub})
        await flushPromises()
        await openTab(w, tab)

        const fields = substituteFields(w)
        expect(fields.length).toBeGreaterThan(0)
        expect(fields.every(f => f.props('model') === 'Food')).toBe(true)

        w.unmount()
    })

    it('writes a substitute picked on the Hierarchy tab to the same list the Miscellaneous tab shows', async () => {
        const w = mountEditor(makeFood({id: 5, name: 'Butter'}), {ModelSelect: SubstitutesStub})
        await flushPromises()
        const margarine = makeFood({id: 9, name: 'Margarine'})

        await openTab(w, 'hierarchy')
        substituteFields(w)[0].vm.$emit('update:modelValue', [margarine])
        await flushPromises()
        expect((w.vm as any).editingObj.substitute).toEqual([margarine])

        await openTab(w, 'misc')
        const misc = substituteFields(w)
        expect(misc.length).toBeGreaterThan(0)
        expect(misc.every(f => f.props('modelValue').length === 1)).toBe(true)

        w.unmount()
    })
})

describe('FoodEditor - deleting a unit conversion', () => {
    const conversion = {id: 21, food: {id: 5, name: 'Flour'}, baseAmount: 1, baseUnit: {id: 1, name: 'cup'}, convertedAmount: 120, convertedUnit: {id: 2, name: 'g'}}

    beforeEach(() => {
        resetApiMock()
        ;(apiMock as any).apiUnitConversionList = vi.fn().mockResolvedValue({results: [conversion], count: 1})
    })

    async function openConversions() {
        const w = mountEditor(makeFood({id: 5, name: 'Flour'}))
        await flushPromises()
        ;(w.vm as any).tab = 'conversions'
        await flushPromises()
        expect(w.text()).toContain('cup')
        return w
    }

    const pressDelete = async (w: ReturnType<typeof mountEditor>) => {
        await w.findAll('button').find(b => b.find('.fa-trash-can, .fa-trash, .fa-trash-alt').exists())!.trigger('click')
        await flushPromises()
    }

    it('deletes the only conversion on the server and takes it off the list', async () => {
        ;(apiMock as any).apiUnitConversionDestroy = vi.fn().mockResolvedValue({})
        const w = await openConversions()

        await pressDelete(w)

        expect(apiMock.apiUnitConversionDestroy).toHaveBeenCalledWith({id: 21})
        expect(w.text()).not.toContain('cup')
        w.unmount()
    })

    it('reports a delete the server refused', async () => {
        const failure = new Error('nope')
        ;(apiMock as any).apiUnitConversionDestroy = vi.fn().mockRejectedValue(failure)
        const w = await openConversions()
        const addError = vi.spyOn(useMessageStore(), 'addError').mockImplementation(() => {})

        await pressDelete(w)

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.DELETE_ERROR, failure)
        w.unmount()
    })

    const second = {id: 22, food: {id: 5, name: 'Flour'}, baseAmount: 1, baseUnit: {id: 3, name: 'spoon'}, convertedAmount: 8, convertedUnit: {id: 2, name: 'g'}}

    async function openTwo() {
        ;(apiMock as any).apiUnitConversionList = vi.fn().mockResolvedValue({results: [conversion, second], count: 2})
        const w = await openConversions()
        const store = useMessageStore()
        const addMessage = vi.spyOn(store, 'addMessage')
        const addError = vi.spyOn(store, 'addError').mockImplementation(() => {})
        return {w, addMessage, addError}
    }

    const ids = (w: ReturnType<typeof mountEditor>) => (w.vm as any).unitConversions.map((c: any) => c.id)
    const undo = async (addMessage: any) => {
        await addMessage.mock.calls.at(-1)![4].callback()
        await flushPromises()
    }

    it('takes only the deleted conversion off the list', async () => {
        ;(apiMock as any).apiUnitConversionDestroy = vi.fn().mockResolvedValue({})
        const {w} = await openTwo()

        await pressDelete(w)

        expect(ids(w)).toEqual([22])
        w.unmount()
    })

    it('takes only that conversion off the list when its edit dialog deletes it', async () => {
        const {w} = await openTwo()

        w.findComponent({name: 'ModelEditDialog'}).vm.$emit('delete')
        await flushPromises()

        expect(ids(w)).toEqual([22])
        w.unmount()
    })

    it('offers Undo, which creates the conversion again where it was', async () => {
        ;(apiMock as any).apiUnitConversionDestroy = vi.fn().mockResolvedValue({})
        ;(apiMock as any).apiUnitConversionCreate = vi.fn().mockResolvedValue({...conversion, id: 31})
        ;(apiMock as any).apiFoodRetrieve = vi.fn().mockResolvedValue(conversion.food)
        const {w, addMessage} = await openTwo()

        await pressDelete(w)
        expect(addMessage.mock.calls.map((c: any) => [c[1], c[4].label])).toEqual([[{title: 'Deleted', text: ''}, 'Undo']])

        await undo(addMessage)

        expect((apiMock as any).apiUnitConversionCreate.mock.calls).toEqual([[{unitConversion: {...conversion, id: undefined}}]])
        expect(ids(w)).toEqual([31, 22])
        w.unmount()
    })

    // the create also writes the food it is handed, so it must not be the one read when the tab opened
    it('creates the conversion again with the food as it is at the time of the Undo', async () => {
        const renamed = {id: 5, name: 'Wheat flour'}
        ;(apiMock as any).apiUnitConversionDestroy = vi.fn().mockResolvedValue({})
        ;(apiMock as any).apiUnitConversionCreate = vi.fn().mockResolvedValue({...conversion, id: 31})
        ;(apiMock as any).apiFoodRetrieve = vi.fn().mockResolvedValue(renamed)
        const {w, addMessage} = await openTwo()

        await pressDelete(w)
        await undo(addMessage)

        expect((apiMock as any).apiFoodRetrieve.mock.calls).toEqual([[{id: 5}]])
        expect((apiMock as any).apiUnitConversionCreate.mock.calls[0][0].unitConversion.food).toEqual(renamed)
        w.unmount()
    })

    it('reports an Undo that fails and leaves the conversion off', async () => {
        const failure = new Error('nope')
        ;(apiMock as any).apiUnitConversionDestroy = vi.fn().mockResolvedValue({})
        ;(apiMock as any).apiUnitConversionCreate = vi.fn().mockRejectedValue(failure)
        ;(apiMock as any).apiFoodRetrieve = vi.fn().mockResolvedValue(conversion.food)
        const {w, addMessage, addError} = await openTwo()

        await pressDelete(w)
        await undo(addMessage)

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.CREATE_ERROR, failure)
        expect(ids(w)).toEqual([22])
        w.unmount()
    })

    it('puts a conversion the server would not delete back where it was, with no Undo', async () => {
        ;(apiMock as any).apiUnitConversionDestroy = vi.fn().mockRejectedValue(new Error('nope'))
        const {w, addMessage} = await openTwo()

        await pressDelete(w)

        expect(ids(w)).toEqual([21, 22])
        expect(addMessage).not.toHaveBeenCalled()
        w.unmount()
    })

    it('removes a conversion that was never saved without asking the server or offering Undo', async () => {
        ;(apiMock as any).apiUnitConversionDestroy = vi.fn().mockResolvedValue({})
        const {w, addMessage} = await openTwo()
        await w.findAll('button').find(b => b.text().includes('Add'))!.trigger('click')
        await flushPromises()

        const deletes = w.findAll('button').filter(b => b.find('.fa-trash-can, .fa-trash, .fa-trash-alt').exists())
        await deletes.at(-1)!.trigger('click')
        await flushPromises()

        expect(ids(w)).toEqual([21, 22])
        expect((apiMock as any).apiUnitConversionDestroy).not.toHaveBeenCalled()
        expect(addMessage).not.toHaveBeenCalled()
        w.unmount()
    })
})

// the base draws the buttons; what they do is what the editor hands it
describe('FoodEditor wiring to ModelEditorBase', () => {
    async function mounted() {
        resetApiMock()
        ;(apiMock as any).apiFoodUpdate = vi.fn().mockImplementation(async ({food}: any) => food)
        ;(apiMock as any).apiFoodDestroy = vi.fn().mockResolvedValue({})
        const w = mountEditor(makeFood({id: 5, name: 'Chicken Breast'}))
        await flushPromises()
        return {w, base: w.findComponent(ModelEditorBase)}
    }

    it('saves when the base asks to', async () => {
        const {w, base} = await mounted()

        base.vm.$emit('save')
        await flushPromises()

        expect((apiMock as any).apiFoodUpdate).toHaveBeenCalledWith(expect.objectContaining({id: 5}))
        expect((apiMock as any).apiFoodDestroy).not.toHaveBeenCalled()
        w.unmount()
    })

    it('saves the unit conversions too when the base asks to save', async () => {
        resetApiMock()
        const conversion = {id: 21, baseAmount: 1, convertedAmount: 120, baseUnit: {id: 1, name: 'cup'}, convertedUnit: {id: 2, name: 'gram'}}
        ;(apiMock as any).apiFoodUpdate = vi.fn().mockImplementation(async ({food}: any) => food)
        ;(apiMock as any).apiUnitConversionList = vi.fn().mockResolvedValue({results: [conversion], count: 1})
        ;(apiMock as any).apiUnitConversionUpdate = vi.fn().mockResolvedValue(conversion)
        const w = mountEditor(makeFood({id: 5, name: 'Chicken Breast'}))
        await flushPromises()
        // conversions are only loaded once their tab has been opened
        ;(w.vm as any).tab = 'conversions'
        await flushPromises()

        w.findComponent(ModelEditorBase).vm.$emit('save')
        await flushPromises()

        expect((apiMock as any).apiUnitConversionUpdate).toHaveBeenCalledWith(expect.objectContaining({id: 21}))
        w.unmount()
    })

    it('deletes when the base asks to', async () => {
        const {w, base} = await mounted()

        base.vm.$emit('delete')
        await flushPromises()

        expect((apiMock as any).apiFoodDestroy).toHaveBeenCalledWith({id: 5})
        expect(w.emitted('delete')).toHaveLength(1)
        expect((apiMock as any).apiFoodUpdate).not.toHaveBeenCalled()
        w.unmount()
    })

    it('tells its parent to close when the base asks to', async () => {
        const {w, base} = await mounted()

        base.vm.$emit('close')

        expect(w.emitted('close')).toHaveLength(1)
        expect(w.emitted('delete')).toBeUndefined()
        expect((apiMock as any).apiFoodUpdate).not.toHaveBeenCalled()
        w.unmount()
    })
})
