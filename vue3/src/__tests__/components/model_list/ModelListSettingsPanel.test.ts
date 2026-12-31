import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'
import {createPinia, setActivePinia} from 'pinia'
import {ref} from 'vue'

vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: vi.fn(), replace: vi.fn()}),
}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))

vi.mock('@/composables/useTouchDetect', async () => {
    const {ref} = await import('vue')
    const hasTouchInput = ref(false)
    return {useTouchDetect: () => ({hasTouchInput})}
})

import {setTestDisplay} from '@/__tests__/testDisplay'
import {useTouchDetect} from '@/composables/useTouchDetect'
import ModelListSettingsPanel from '@/components/model_list/ModelListSettingsPanel.vue'
import {MODEL_LIST_SETTINGS_KEY} from '@/composables/modellist/useModelListSettings'
import type {Model} from '@/types/Models'
import type {ActionDef} from '@/composables/modellist/types'

const MODEL: Model = {
    name: 'Food', localizationKey: 'Food', localizationKeyDescription: 'Food',
    icon: 'fa-solid fa-apple', toStringKeys: ['name'], itemValue: 'id', itemLabel: 'name',
    isAdvancedDelete: false, isPaginated: true, tableHeaders: [],
} as unknown as Model

const ACTION_DEFS: ActionDef[] = [
    {key: 'edit', labelKey: 'Edit', icon: 'fa-solid fa-pen'} as ActionDef,
    {key: 'delete', labelKey: 'Delete', icon: 'fa-solid fa-trash'} as ActionDef,
]

function mountPanel(extraProps: Record<string, any> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const pinia = createPinia()

    return mount(ModelListSettingsPanel, {
        props: {modelValue: true, model: MODEL, actionDefs: ACTION_DEFS, ...extraProps},
        global: {
            plugins: [pinia, i18n],
            // a navigation drawer needs a layout around it; here it only has to render its content
            stubs: {VNavigationDrawer: {template: '<div><slot /></div>'}},
            provide: {
                [MODEL_LIST_SETTINGS_KEY as unknown as string]: {
                    isPinned: ref(false), showStats: ref(false), showColumnHeaders: ref(true),
                    treeEnabled: ref(false), quickActionKeys: ref([]), desktopSubtitleKeys: ref([]),
                    mobileSubtitleKeys: ref([]), swipeEnabled: ref(true), swipeLeftKeys: ref([]),
                    swipeRightKeys: ref([]), swipeHintDismissed: ref(false),
                    includeChildren: ref(true),
                },
            },
        },
        attachTo: document.body,
    })
}

describe('ModelListSettingsPanel — swipe action picker dialog', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
    })

    // v-dialog teleports to document.body — the swipe-picker dialog isn't inside the wrapper's
    // own root, so query document.body directly and scope to the overlay containing the title
    // (there's also the settings panel's own outer dialog in the DOM).
    function findSwipePickerCloseButton(): HTMLElement | undefined {
        const overlays = Array.from(document.body.querySelectorAll('.v-overlay'))
        const swipeOverlay = overlays.find(o => o.textContent?.includes('SelectAction'))
        return swipeOverlay?.querySelector('.fa-xmark')?.closest('button') as HTMLElement | undefined
    }

    it('uses VClosableCardTitle (with a close button), not a raw v-card-title', async () => {
        const w = mountPanel()
        ;(w.vm as any).openSwipePicker('left')
        await w.vm.$nextTick()
        await new Promise(r => setTimeout(r, 0))

        // VClosableCardTitle renders a close icon button ($close, which the app maps to fa-xmark); a raw v-card-title never did.
        // (VClosableCardTitle's own click-closes behavior is covered by its own component test —
        // interacting with a teleported v-dialog's content is documented as unreliable under jsdom
        // in this codebase, so this test only asserts the structural fix: which title component
        // is actually in use.)
        expect(findSwipePickerCloseButton()).toBeTruthy()
        w.unmount()
    })
})

describe('ModelListSettingsPanel — items per page', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
    })

    // the paging bar has no items-per-page control; it is set here
    it('lets the user pick how many items a page shows', async () => {
        const w = mountPanel({pageSize: 25, pageSizeOptions: [10, 25, 50, 100]})
        const select: any = w.findComponent('[data-test="page-size-select"]')

        expect(select.exists()).toBe(true)
        expect(select.props('modelValue')).toBe(25)
        select.vm.$emit('update:modelValue', 50)

        expect(w.emitted('update:pageSize')![0]).toEqual([50])
        w.unmount()
    })

    it('has no such setting for a page that gives no page sizes', () => {
        const w = mountPanel()

        expect(w.find('[data-test="page-size-select"]').exists()).toBe(false)
        w.unmount()
    })
})

describe('ModelListSettingsPanel switches, columns and pin', () => {
    let wrapper: any

    beforeEach(() => setActivePinia(createPinia()))
    afterEach(() => {
        wrapper?.unmount()
        wrapper = undefined
        setTestDisplay({})
        useTouchDetect().hasTouchInput.value = false
        document.body.innerHTML = ''
    })

    const listModel = {...MODEL, isTree: true, listSettings: {settingsKey: 'food', settingsPanel: true, treeEnabled: true, statsFooter: true, mobileList: true}}

    function mountWith(props: Record<string, any> = {}) {
        const settings = {
            isPinned: ref(false), showStats: ref(false), showColumnHeaders: ref(true),
            treeEnabled: ref(false), quickActionKeys: ref<string[]>([]), desktopSubtitleKeys: ref<string[]>([]),
            mobileSubtitleKeys: ref<string[]>([]), swipeEnabled: ref(true), swipeLeftKeys: ref<string[]>([]),
            swipeRightKeys: ref<string[]>([]), swipeHintDismissed: ref(false), includeChildren: ref(true),
        }
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        wrapper = mount(ModelListSettingsPanel, {
            props: {modelValue: true, model: listModel as any, actionDefs: ACTION_DEFS, ...props},
            global: {
                plugins: [createPinia(), i18n],
                stubs: {VNavigationDrawer: {template: '<div><slot /></div>'}},
                provide: {[MODEL_LIST_SETTINGS_KEY as unknown as string]: settings},
            },
        })
        return settings
    }

    const switchFor = (label: string) => wrapper.findAll('.v-switch').find((s: any) => s.text() === label)!.get('input')
    const chip = (text: string) => wrapper.findAll('.v-chip').find((c: any) => c.text() === text)!

    it('turns stats and tree view on and column headers off, each its own setting', async () => {
        setTestDisplay({mobileBreakpoint: 0})
        const settings = mountWith({allColumns: [{key: 'numrecipe', title: 'Recipes'}]})

        await switchFor('ShowStats').setValue(true)
        expect([settings.showStats.value, settings.treeEnabled.value, settings.showColumnHeaders.value]).toEqual([true, false, true])
        await switchFor('TreeView').setValue(true)
        await switchFor('ShowColumnHeaders').setValue(false)
        expect([settings.showStats.value, settings.treeEnabled.value, settings.showColumnHeaders.value]).toEqual([true, true, false])
    })

    it('has no stats or tree switch for a model without them', () => {
        mountWith({model: MODEL})

        expect(wrapper.findAll('.v-switch').map((s: any) => s.text())).toEqual([])
    })

    it('toggles the column that is ticked and sets its display mode, and never offers the name column', async () => {
        setTestDisplay({mobileBreakpoint: 0})
        const toggleColumn = vi.fn()
        const setDisplayMode = vi.fn()
        mountWith({
            allColumns: [{key: 'name', title: 'Name'}, {key: 'numrecipe', title: 'Recipes'}, {key: 'shopping', title: 'Shopping', hasDisplayMode: true}],
            isColumnVisible: (key: string) => key === 'shopping',
            getDisplayMode: () => 'text',
            toggleColumn, setDisplayMode,
        })
        const boxes = wrapper.findAll('input[type="checkbox"]').filter((b: any) => !b.element.closest('.v-switch'))

        expect(boxes.map((b: any) => b.element.checked)).toEqual([false, true])
        await boxes[0].setValue(true)
        expect(toggleColumn.mock.calls).toEqual([['numrecipe']])

        await wrapper.get('.v-btn-toggle .fa-icons').element.closest('button').click()
        expect(setDisplayMode.mock.calls).toEqual([['shopping', 'icon']])
    })

    it('allows two subtitle columns on a desktop', async () => {
        setTestDisplay({mobileBreakpoint: 0})
        const settings = mountWith({allColumns: [{key: 'a', title: 'A'}, {key: 'b', title: 'B'}, {key: 'c', title: 'C'}]})

        await chip('A').trigger('click')
        await chip('B').trigger('click')
        await chip('C').trigger('click')
        expect(settings.desktopSubtitleKeys.value).toEqual(['a', 'b'])
        expect(chip('C').classes()).toContain('v-chip--disabled')
        await chip('A').trigger('click')
        expect(settings.desktopSubtitleKeys.value).toEqual(['b'])
        expect(settings.mobileSubtitleKeys.value).toEqual([])
    })

    it('pins and unpins the panel', async () => {
        setTestDisplay({mobileBreakpoint: 0})
        const settings = mountWith()

        await wrapper.get('[aria-label="Pin"]').trigger('click')
        expect(settings.isPinned.value).toBe(true)
        await wrapper.get('[aria-label="Unpin"]').trigger('click')
        expect(settings.isPinned.value).toBe(false)
    })

    // on a phone the panel is a sheet outside the wrapper, so its chips are found as components
    const press = (text: string) => wrapper.findAllComponents({name: 'VChip'}).find((c: any) => c.text() === text)!.trigger('click')

    it.each([['desktop', 0, 4], ['mobile', 99999, 3]])('ticks quick actions on and off, up to the %s limit', async (_name, breakpoint, limit) => {
        setTestDisplay({mobileBreakpoint: breakpoint})
        const actionDefs = ['a', 'b', 'c', 'd', 'e'].map(key => ({key, labelKey: `action-${key}`, icon: 'fa-solid fa-pen'}))
        const settings = mountWith({actionDefs})

        for (const key of ['a', 'b', 'c', 'd', 'e']) await press(`action-${key}`)
        expect(settings.quickActionKeys.value).toEqual(['a', 'b', 'c', 'd', 'e'].slice(0, limit))
        await press('action-a')
        expect(settings.quickActionKeys.value).toEqual(['b', 'c', 'd', 'e'].slice(0, limit - 1))
    })

    it('allows two subtitle columns on a phone, apart from the desktop ones', async () => {
        setTestDisplay({mobileBreakpoint: 99999})
        const settings = mountWith({allColumns: [{key: 'a', title: 'A'}, {key: 'b', title: 'B'}, {key: 'c', title: 'C'}]})

        await press('A')
        await press('B')
        await press('C')
        expect(settings.mobileSubtitleKeys.value).toEqual(['a', 'b'])
        await press('A')
        expect(settings.mobileSubtitleKeys.value).toEqual(['b'])
        expect(settings.desktopSubtitleKeys.value).toEqual([])
    })

    it.each(['left', 'right'])('removes the pressed swipe action from the %s side only', async (side) => {
        setTestDisplay({mobileBreakpoint: 99999})
        useTouchDetect().hasTouchInput.value = true
        const settings = mountWith({})
        settings.swipeRightKeys.value = ['edit', 'delete']
        settings.swipeLeftKeys.value = ['edit', 'delete']
        await flushPromises()
        // the first column of buttons is the swipe to the right, the second the swipe to the left
        // the first column of buttons is the swipe to the right, the second the swipe to the left
        const remove = wrapper.findAllComponents({name: 'VBtn'}).filter((b: any) => b.attributes('aria-label') === 'Remove')

        await remove[side === 'right' ? 0 : 2].trigger('click')

        const [kept, untouched] = side === 'right' ? [settings.swipeRightKeys, settings.swipeLeftKeys] : [settings.swipeLeftKeys, settings.swipeRightKeys]
        expect(kept.value).toEqual(['delete'])
        expect(untouched.value).toEqual(['edit', 'delete'])
    })

    // a page may leave the column and filter props out; what stands in for them answers as a function of that kind would
    it('shows every column as visible, with its name as text, when the page gives no column props', () => {
        setTestDisplay({mobileBreakpoint: 0})
        mountWith({allColumns: [{key: 'shopping', title: 'Shopping', hasDisplayMode: true}]})

        expect(wrapper.findAll('input[type="checkbox"]').filter((b: any) => !b.element.closest('.v-switch')).map((b: any) => b.element.checked)).toEqual([true])
        expect(wrapper.findComponent({name: 'VBtnToggle'}).props('modelValue')).toBe('text')
    })

    it('has no value for any filter when the page gives no filter props', () => {
        setTestDisplay({mobileBreakpoint: 0})
        mountWith({activeTab: 'filters'})

        expect(wrapper.findComponent({name: 'FilterPanel'}).props('getFilter')('name')).toBeUndefined()
    })

    // real clicks: the Add button opens the picker and its close button closes it without adding
    it('opens the swipe picker from Add and closes it from its close button', async () => {
        setTestDisplay({mobileBreakpoint: 99999})
        useTouchDetect().hasTouchInput.value = true
        const settings = mountWith({})
        const i = () => (wrapper.vm as any).swipePickerOpen

        const add = Array.from(document.body.querySelectorAll('button')).concat(wrapper.findAll('button').map((b: any) => b.element))
            .find(b => b.textContent?.trim() === 'Add') as HTMLElement
        add.click()
        await flushPromises()
        expect(i()).toBe(true)

        const picker = Array.from(document.body.querySelectorAll('.v-overlay')).find(o => o.textContent?.includes('SelectAction') ? o.textContent.includes('Edit') : false)!
        ;(picker.querySelector('.fa-xmark')!.closest('button') as HTMLElement).click()
        await flushPromises()

        expect(i()).toBe(false)
        expect(settings.swipeRightKeys.value).toEqual([])
        expect(settings.swipeLeftKeys.value).toEqual([])
    })
})
