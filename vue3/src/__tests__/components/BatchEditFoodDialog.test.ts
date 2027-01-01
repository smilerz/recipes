/**
 * Regression coverage for BatchEditFoodDialog: a tall dialog, the pilot for header and footer that step aside while its content scrolls.
 * Its header must be the scroll-aware one and its footer the pinned one, and Cancel must still close it.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '../api-mock'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
const {addErrorMock} = vi.hoisted(() => ({addErrorMock: vi.fn()}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError: addErrorMock, addPreparedMessage: vi.fn()})}))

import BatchEditFoodDialog from '@/components/dialogs/BatchEditFoodDialog.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {BatchEdit: 'Batch edit', Cancel: 'Cancel', Update: 'Update', More: 'More'}}, missingWarn: false, fallbackWarn: false})
    return mount(BatchEditFoodDialog, {
        props: {items: [], modelValue: true},
        global: {plugins: [i18n], stubs: {VDialog: {template: '<div class="dialog-stub"><slot /></div>'}, ModelSelect: true}},
    })
}

describe('BatchEditFoodDialog', () => {
    it.each([
        ['substitute_siblings', 'substituteSiblings', 'substituteChildren'],
        ['substitute_children', 'substituteChildren', 'substituteSiblings'],
    ])('sends the %s switch as %s', async (label, sent, other) => {
        const w = await openedWith([{id: 3}])
        apiMock.apiFoodBatchUpdateUpdate.mockResolvedValue({})

        w.findAllComponents({name: 'VSelect'}).find(s => s.props('label') === label)!.vm.$emit('update:modelValue', true)
        await pressUpdate(w)

        const body = apiMock.apiFoodBatchUpdateUpdate.mock.calls[0]![0].foodBatchUpdate
        expect([body[sent], body[other]]).toEqual([true, undefined])
    })

    it('has a header pinned to the top of the dialog that carries its title and close button', () => {
        const w = mountDialog()
        expect(w.get('.chrome-bar--top').text()).toContain('Batch edit')
        expect(w.find('.chrome-bar--top button').exists()).toBe(true)
    })

    it('has its Cancel and Update buttons in a footer pinned to the bottom of the dialog', () => {
        const w = mountDialog()
        const footer = w.get('.chrome-bar--bottom')
        expect(footer.text()).toContain('Cancel')
        expect(footer.text()).toContain('Update')
    })

    it('closes with Cancel', async () => {
        const w = mountDialog()
        const cancel = w.findAll('.chrome-bar--bottom button').find(b => b.text().includes('Cancel'))!
        await cancel.trigger('click')
        expect(w.emitted('update:modelValue')?.[0]).toEqual([false])
    })

    // regression coverage (written after the dialog moved onto BatchActionDialog)
    it('updates the selected foods when Update is pressed, then reports the change', async () => {
        resetApiMock()
        apiMock.apiFoodBatchUpdateUpdate.mockResolvedValue({})
        const w = mountDialog()
        await w.setProps({items: [{id: 3}, {id: 5}] as any, modelValue: false})
        await w.setProps({modelValue: true})

        await w.findAll('.chrome-bar--bottom button').find(b => b.text().includes('Update'))!.trigger('click')
        await flushPromises()

        expect(apiMock.apiFoodBatchUpdateUpdate).toHaveBeenCalledWith(expect.objectContaining({foodBatchUpdate: expect.objectContaining({foods: [3, 5]})}))
        expect(w.emitted('change')).toHaveLength(1)
        expect(w.emitted('update:modelValue')).toEqual([[false]])
    })

    it('sends the foods selected now when it is opened again on another selection', async () => {
        const w = await openedWith([{id: 3}])
        apiMock.apiFoodBatchUpdateUpdate.mockResolvedValue({})
        await w.setProps({modelValue: false})
        await w.setProps({items: [{id: 8}, {id: 9}] as any})
        await w.setProps({modelValue: true})

        await pressUpdate(w)

        expect(apiMock.apiFoodBatchUpdateUpdate.mock.calls[0]![0].foodBatchUpdate.foods).toEqual([8, 9])
    })

    async function openedWith(items: any[]) {
        resetApiMock()
        addErrorMock.mockReset()
        const w = mountDialog()
        await w.setProps({items, modelValue: false})
        await w.setProps({modelValue: true})
        return w
    }

    const pressUpdate = async (w: ReturnType<typeof mountDialog>) => {
        await w.findAll('.chrome-bar--bottom button').find(b => b.text().includes('Update'))!.trigger('click')
        await flushPromises()
    }

    it('sends what each field was set to under its own name', async () => {
        const w = await openedWith([{id: 3}])
        apiMock.apiFoodBatchUpdateUpdate.mockResolvedValue({})

        // the model selects in the order the dialog shows them
        const pickers = ['category', 'substituteAdd', 'substituteRemove', 'substituteSet', 'parentSet',
            'inheritFieldsAdd', 'inheritFieldsRemove', 'inheritFieldsSet',
            'childInheritFieldsAdd', 'childInheritFieldsRemove', 'childInheritFieldsSet']
        const selects = w.findAllComponents({name: 'ModelSelect'})
        expect(selects).toHaveLength(pickers.length)
        selects.forEach((select, i) => select.vm.$emit('update:modelValue', 100 + i))

        const choose = (label: string, value: boolean) => w.findAllComponents({name: 'VSelect'}).find(s => s.props('label') === label)!.vm.$emit('update:modelValue', value)
        choose('Ignore_Shopping', true)
        choose('OnHand', false)
        choose('RemoveParent', true)

        const boxes = w.findAll('input[type="checkbox"]')
        for (const box of boxes) await box.setValue(true)

        await pressUpdate(w)

        expect(apiMock.apiFoodBatchUpdateUpdate).toHaveBeenCalledWith({foodBatchUpdate: {
            foods: [3],
            ...Object.fromEntries(pickers.map((name, i) => [name, 100 + i])),
            ignoreShopping: true, onHand: false, parentRemove: true,
            substituteRemoveAll: true, inheritFieldsRemoveAll: true, childInheritFieldsRemoveAll: true,
        }})
    })

    // one of each at a time: with all of them set, two swapped fields send the same thing
    const switches = ['ignoreShopping', 'onHand', 'parentRemove']
    it.each(['Ignore_Shopping', 'OnHand', 'RemoveParent'].map((label, i) => [label, switches[i]]))('sends the %s choice as %s alone', async (label, field) => {
        const w = await openedWith([{id: 3}])
        apiMock.apiFoodBatchUpdateUpdate.mockResolvedValue({})

        w.findAllComponents({name: 'VSelect'}).find(s => s.props('label') === label)!.vm.$emit('update:modelValue', true)
        await pressUpdate(w)

        const sent = apiMock.apiFoodBatchUpdateUpdate.mock.calls[0][0].foodBatchUpdate
        expect(switches.filter(name => sent[name] === true)).toEqual([field])
    })

    const removeAll = ['substituteRemoveAll', 'inheritFieldsRemoveAll', 'childInheritFieldsRemoveAll']
    it.each(removeAll.map((field, i) => [field, i]))('sends %s for its own checkbox alone', async (field, index) => {
        const w = await openedWith([{id: 3}])
        apiMock.apiFoodBatchUpdateUpdate.mockResolvedValue({})

        await w.findAll('input[type="checkbox"]')[index as number].setValue(true)
        await pressUpdate(w)

        const sent = apiMock.apiFoodBatchUpdateUpdate.mock.calls[0][0].foodBatchUpdate
        expect(removeAll.filter(name => sent[name] === true)).toEqual([field])
    })

    it('stays open and reports an update that failed', async () => {
        const w = await openedWith([{id: 3}])
        const failure = new Error('nope')
        apiMock.apiFoodBatchUpdateUpdate.mockRejectedValue(failure)

        await pressUpdate(w)

        expect(addErrorMock).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, failure)
        expect(w.emitted('change')).toBeUndefined()
        expect((w.emitted('update:modelValue') ?? []).filter(e => e[0] === false)).toHaveLength(0)
    })

    it('starts with an empty request when it is opened again', async () => {
        const w = await openedWith([{id: 3}])
        apiMock.apiFoodBatchUpdateUpdate.mockResolvedValue({})
        ;(w.vm as any).batchUpdateRequest.foodBatchUpdate.parentSet = 7
        ;(w.vm as any).batchUpdateRequest.foodBatchUpdate.substituteRemoveAll = true
        await w.setProps({modelValue: false})
        await w.setProps({modelValue: true})

        await pressUpdate(w)

        expect(apiMock.apiFoodBatchUpdateUpdate.mock.calls[0]![0]).toEqual({foodBatchUpdate: {foods: [3]}})
    })

    it('cannot update when no food is selected', async () => {
        const w = await openedWith([])
        const update = w.findAll('.chrome-bar--bottom button').find(b => b.text().includes('Update'))!

        expect(update.attributes('disabled')).toBeDefined()
    })
})
