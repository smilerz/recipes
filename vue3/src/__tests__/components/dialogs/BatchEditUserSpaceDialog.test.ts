/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first).
 * BatchEditUserSpaceDialog: set the household and groups of several users of the space at once.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
const addError = vi.hoisted(() => vi.fn())
const addPreparedMessage = vi.hoisted(() => vi.fn())
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError, addPreparedMessage})}))

import BatchEditUserSpaceDialog from '@/components/dialogs/BatchEditUserSpaceDialog.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})
// stands in for the model selects: one button per select that picks a fixed value
const ModelSelectStub = defineComponent({
    props: ['model', 'modelValue'], emits: ['update:modelValue'],
    setup(props, {emit}) { return () => h('button', {'data-test': `pick-${props.model}`, onClick: () => emit('update:modelValue', props.model === 'Household' ? 4 : [8, 9])}) },
})

async function mountOpenDialog(items: any[] = [{id: 1}, {id: 2}]) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(BatchEditUserSpaceDialog, {props: {items, modelValue: false}, global: {plugins: [i18n], stubs: {VDialog: OpenDialog, ModelSelect: ModelSelectStub}}})
    await wrapper.setProps({modelValue: true})
    return wrapper
}

const button = (wrapper: Awaited<ReturnType<typeof mountOpenDialog>>, text: string) => wrapper.findAll('button').find(b => b.text() === text)!

describe('BatchEditUserSpaceDialog', () => {
    beforeEach(() => { resetApiMock(); addError.mockClear(); addPreparedMessage.mockClear(); apiMock.apiUserSpaceBatchUpdateUpdate = vi.fn() })

    it('states how many users it is about to update', async () => {
        const wrapper = await mountOpenDialog()

        expect(wrapper.text()).toContain('BatchEditUpdatingItemsCount')
    })

    it('updates the selected users with the chosen household and groups, then reports the change', async () => {
        apiMock.apiUserSpaceBatchUpdateUpdate.mockResolvedValue({})
        const wrapper = await mountOpenDialog()
        await wrapper.find('[data-test="pick-Household"]').trigger('click')
        await wrapper.find('[data-test="pick-Group"]').trigger('click')

        await button(wrapper, 'Update').trigger('click')
        await flushPromises()

        expect(apiMock.apiUserSpaceBatchUpdateUpdate).toHaveBeenCalledWith({userSpaceBatchUpdate: {userSpaces: [1, 2], household: 4, groupSet: [8, 9]}})
        expect(wrapper.emitted('change')).toHaveLength(1)
        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
    })

    it('sends the users selected now when it is opened again on another selection', async () => {
        apiMock.apiUserSpaceBatchUpdateUpdate.mockResolvedValue({})
        const wrapper = await mountOpenDialog()
        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({items: [{id: 8}, {id: 9}] as any})
        await wrapper.setProps({modelValue: true})

        await button(wrapper, 'Update').trigger('click')
        await flushPromises()

        expect(apiMock.apiUserSpaceBatchUpdateUpdate.mock.calls[0]![0].userSpaceBatchUpdate.userSpaces).toEqual([8, 9])
    })

    it('starts with an empty request when it is opened again', async () => {
        apiMock.apiUserSpaceBatchUpdateUpdate.mockResolvedValue({})
        const wrapper = await mountOpenDialog()
        await wrapper.find('[data-test="pick-Household"]').trigger('click')
        await wrapper.find('[data-test="pick-Group"]').trigger('click')
        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({modelValue: true})

        await button(wrapper, 'Update').trigger('click')
        await flushPromises()

        expect(apiMock.apiUserSpaceBatchUpdateUpdate.mock.calls[0]![0]).toEqual({userSpaceBatchUpdate: {userSpaces: [1, 2]}})
    })

    it('cannot update when no users were given', async () => {
        const wrapper = await mountOpenDialog([])

        expect((button(wrapper, 'Update').element as HTMLButtonElement).disabled).toBe(true)
    })

    it('reports a failed update, stays open and reports no change', async () => {
        const failure = new Error('nope')
        apiMock.apiUserSpaceBatchUpdateUpdate.mockRejectedValue(failure)
        const wrapper = await mountOpenDialog()

        await button(wrapper, 'Update').trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, failure)
        expect(wrapper.emitted('change')).toBeUndefined()
    })

    it('disables Cancel and shows Update as busy while the update runs', async () => {
        apiMock.apiUserSpaceBatchUpdateUpdate.mockReturnValue(new Promise(() => {}))
        const wrapper = await mountOpenDialog()

        await button(wrapper, 'Update').trigger('click')

        expect((button(wrapper, 'Cancel').element as HTMLButtonElement).disabled).toBe(true)
        expect(button(wrapper, 'Update').classes()).toContain('v-btn--loading')
    })

    it('closes from Cancel without updating anything', async () => {
        const wrapper = await mountOpenDialog()

        await button(wrapper, 'Cancel').trigger('click')

        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
        expect(apiMock.apiUserSpaceBatchUpdateUpdate).not.toHaveBeenCalled()
    })
})
