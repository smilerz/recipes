/**
 * The automation editor and the limit on enabled rules: the capped types say so under the type field, and a refused save shows the server's reason.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {defineComponent} from 'vue'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {createTestRouter} from '@/__tests__/testRouter'
import {ResponseError} from '@/openapi'
import {useMessageStore} from '@/stores/MessageStore'
import en from '@/locales/en.json'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

import AutomationEditor from '@/components/model_editors/AutomationEditor.vue'

const EditorBaseStub = defineComponent({
    name: 'ModelEditorBase',
    emits: ['save'],
    template: '<div><button class="save" @click="$emit(\'save\')" /><slot /></div>',
})

const mounted: {unmount: () => void}[] = []

async function mountEditor(item: Record<string, unknown>) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(AutomationEditor, {
        props: {item} as any,
        global: {
            plugins: [pinia, createI18n({legacy: false, locale: 'en', messages: {en}, missingWarn: false, fallbackWarn: false}), createTestRouter()],
            stubs: {ModelEditorBase: EditorBaseStub},
        },
    })
    mounted.push(wrapper)
    await flushPromises()
    return wrapper
}

const typeField = (w: Awaited<ReturnType<typeof mountEditor>>) => w.findAllComponents({name: 'VSelect'})[0]!

beforeEach(() => {
    resetApiMock()
    localStorage.clear()
})
afterEach(() => mounted.splice(0).forEach(w => w.unmount()))

describe('AutomationEditor rule limit', () => {
    it.each(['TRANSPOSE_WORDS', 'NAME_REPLACE', 'DESCRIPTION_REPLACE', 'INSTRUCTION_REPLACE', 'FOOD_REPLACE', 'UNIT_REPLACE'])(
        'states the limit of 512 enabled rules for %s', async (type) => {
            const w = await mountEditor({id: 3, type})

            expect(typeField(w).text()).toContain('512 enabled rules')
        })

    it.each(['FOOD_ALIAS', 'UNIT_ALIAS', 'KEYWORD_ALIAS', 'NEVER_UNIT'])('states no limit for %s', async (type) => {
        const w = await mountEditor({id: 3, type})

        expect(typeField(w).text()).not.toContain('512')
    })

    it('follows the type that is picked', async () => {
        const w = await mountEditor({id: 3, type: 'FOOD_ALIAS'})

        typeField(w).vm.$emit('update:modelValue', 'TRANSPOSE_WORDS')
        await flushPromises()

        expect(typeField(w).text()).toContain('512 enabled rules')
    })

    // regression coverage: the editor's error report already carries the reason
    it('shows why the server refused to enable one rule too many', async () => {
        const reason = 'A space can have at most 512 enabled rules of this type. Disable or delete a rule first.'
        apiMock.apiAutomationUpdate.mockRejectedValue(new ResponseError(new Response(JSON.stringify({type: [reason]}), {status: 400})))
        const w = await mountEditor({id: 3, type: 'TRANSPOSE_WORDS', disabled: false})

        await w.find('.save').trigger('click')
        await flushPromises()

        await vi.waitFor(() => expect(useMessageStore().snackbarQueue[0]?.msg.text).toContain(reason))
    })
})
