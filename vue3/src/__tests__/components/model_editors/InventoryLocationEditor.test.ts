import {describe, it, expect, vi} from 'vitest'
import {mount} from '@vue/test-utils'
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

function mountEditor(household: ReturnType<typeof makeHousehold> | null) {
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
    })

    it('shows the name of the household the location belongs to', () => {
        const wrapper = mountEditor(makeHousehold({id: 5, name: 'Home'}))

        expect(wrapper.html()).toContain('Home')
    })
})
