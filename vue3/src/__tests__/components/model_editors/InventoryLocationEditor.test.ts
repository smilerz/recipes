import {describe, it, expect, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {defineComponent} from 'vue'
import {makeUserSpace, makeSpace, makeHousehold} from '@/__tests__/factories'

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({value: false}),
}))

import InventoryLocationEditor from '@/components/model_editors/InventoryLocationEditor.vue'
import {createTestRouter} from '@/__tests__/testRouter'

// the server accepts a location only in the household of the user making the request,
// so the editor offers that household and nothing else
const EditorBaseStub = defineComponent({template: '<div><slot /></div>'})
const ModelSelectStub = defineComponent({props: ['model'], template: '<div class="model-select" :data-model="model" />'})

function mountEditor(household: ReturnType<typeof makeHousehold> | null, item?: Record<string, unknown>) {
    const space = makeSpace({id: 1})
    const userSpace = makeUserSpace({id: 7, space: 1, household})
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSpaces = [userSpace]
            store.activeSpace = space
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(InventoryLocationEditor, {
        props: item ? {item: item as any} : {},
        global: {
            plugins: [pinia, i18n, createTestRouter()],
            stubs: {ModelEditorBase: EditorBaseStub, ModelSelect: ModelSelectStub},
        },
    })
}

describe('InventoryLocationEditor household', () => {
    it('puts a new location in the household of the user', () => {
        const household = makeHousehold({id: 5, name: 'Home'})
        const wrapper = mountEditor(household)

        expect((wrapper.vm as any).editingObj.household.id).toBe(5)
    })

    it('does not offer a picker for another household', () => {
        const wrapper = mountEditor(makeHousehold({id: 5, name: 'Home'}))

        expect(wrapper.findAll('.model-select').filter(s => s.attributes('data-model') === 'Household')).toHaveLength(0)
        // the editor did draw its fields: the household is one that cannot be changed, and nothing else picks one
        const field = wrapper.get('[data-test="location-household"] input').element as HTMLInputElement
        expect(field.disabled).toBe(true)
        expect(field.readOnly).toBe(true)
        expect(wrapper.findComponent({name: 'VSelect'}).exists()).toBe(false)
        expect(wrapper.findComponent({name: 'VAutocomplete'}).exists()).toBe(false)
    })

    it('shows the name of the household the location belongs to', () => {
        const wrapper = mountEditor(makeHousehold({id: 5, name: 'Home'}))

        expect(wrapper.html()).toContain('Home')
        const shown = (w: typeof wrapper) => (w.get('[data-test="location-household"] input').element as HTMLInputElement).value
        expect(shown(wrapper)).toBe('Home')
        expect(shown(mountEditor(makeHousehold({id: 6, name: 'Lake house'})))).toBe('Lake house')
    })
})

describe('InventoryLocationEditor without a household, and on an existing location', () => {
    const household = (w: ReturnType<typeof mountEditor>) => (w.get('[data-test="location-household"] input').element as HTMLInputElement).value

    it('leaves the household empty for a user who has none', () => {
        const wrapper = mountEditor(null)

        expect((wrapper.vm as any).editingObj.household).toBeFalsy()
        expect(household(wrapper)).toBe('')
    })

    it('takes the household once the user\'s is known', async () => {
        const wrapper = mountEditor(null)

        useUserPreferenceStore().userSpaces = [makeUserSpace({id: 7, space: 1, household: makeHousehold({id: 5, name: 'Home'})})]
        await flushPromises()

        expect((wrapper.vm as any).editingObj.household.id).toBe(5)
        expect(household(wrapper)).toBe('Home')
    })

    it('keeps the household of an existing location', async () => {
        const wrapper = mountEditor(makeHousehold({id: 5, name: 'Home'}), {id: 3, name: 'Fridge', isFreezer: false, household: {id: 9, name: 'Cabin'}})
        await flushPromises()

        expect((wrapper.vm as any).editingObj.household.id).toBe(9)
        expect(household(wrapper)).toBe('Cabin')
    })
})
