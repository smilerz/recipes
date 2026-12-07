/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first):
 * picking an action in the swipe action picker adds it to the side the picker was opened for and closes the picker.
 */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'
import {createPinia, setActivePinia} from 'pinia'
import {defineComponent, h, ref} from 'vue'

vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: vi.fn(), replace: vi.fn()}),
}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))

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


// shows its content only while open, like the real dialog (which teleports it)
const DialogStub = defineComponent({
    inheritAttrs: false,
    props: ['modelValue'],
    emits: ['update:modelValue'],
    setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) },
})

function mountPanel(left: string[], right: string[]) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const swipeLeftKeys = ref(left)
    const swipeRightKeys = ref(right)
    const wrapper = mount(ModelListSettingsPanel, {
        props: {modelValue: true, model: MODEL, actionDefs: ACTION_DEFS},
        global: {
            plugins: [createPinia(), i18n],
            stubs: {VNavigationDrawer: {template: '<div><slot /></div>'}, VDialog: DialogStub},
            provide: {
                [MODEL_LIST_SETTINGS_KEY as unknown as string]: {
                    isPinned: ref(false), showStats: ref(false), showColumnHeaders: ref(true),
                    treeEnabled: ref(false), quickActionKeys: ref([]), desktopSubtitleKeys: ref([]),
                    mobileSubtitleKeys: ref([]), swipeEnabled: ref(true), swipeLeftKeys,
                    swipeRightKeys, showMobileHeaders: ref(false), swipeHintDismissed: ref(false),
                    includeChildren: ref(true),
                },
            },
        },
    })
    return {wrapper, swipeLeftKeys, swipeRightKeys}
}

const picker = (wrapper: any) => wrapper.findAll('.dialog-stub').find((d: any) => d.text().includes('SelectAction'))

describe('ModelListSettingsPanel swipe action picker', () => {
    beforeEach(() => { setActivePinia(createPinia()) })

    it('lists only the actions not yet assigned to a swipe side', async () => {
        const {wrapper} = mountPanel([], ['delete'])
        ;(wrapper.vm as any).openSwipePicker('left')
        await wrapper.vm.$nextTick()

        const items = picker(wrapper)!.findAll('.v-list-item')
        expect(items).toHaveLength(1)
        expect(items[0].text()).toContain('Edit')
    })

    it('adds the picked action to the side it was opened for and closes', async () => {
        const {wrapper, swipeLeftKeys, swipeRightKeys} = mountPanel([], [])
        ;(wrapper.vm as any).openSwipePicker('right')
        await wrapper.vm.$nextTick()

        await picker(wrapper)!.findAll('.v-list-item').find((i: any) => i.text().includes('Delete'))!.trigger('click')
        await wrapper.vm.$nextTick()

        expect(swipeRightKeys.value).toEqual(['delete'])
        expect(swipeLeftKeys.value).toEqual([])
        expect(picker(wrapper)).toBeUndefined()
    })

    it('adds to the left side when opened for the left', async () => {
        const {wrapper, swipeLeftKeys} = mountPanel([], [])
        ;(wrapper.vm as any).openSwipePicker('left')
        await wrapper.vm.$nextTick()

        await picker(wrapper)!.findAll('.v-list-item').find((i: any) => i.text().includes('Edit'))!.trigger('click')

        expect(swipeLeftKeys.value).toEqual(['edit'])
    })
})
