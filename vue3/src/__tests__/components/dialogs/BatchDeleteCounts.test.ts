/** Delete All says, before anything is deleted, what each item would take with it, and cannot delete an item something else depends on. */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createPinia} from 'pinia'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {createTestRouter} from '@/__tests__/testRouter'
import {makeFood} from '@/__tests__/factories'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

import BatchDeleteDialog from '@/components/dialogs/BatchDeleteDialog.vue'
import DeleteAffectedList from '@/components/display/DeleteAffectedList.vue'

const foods = [makeFood({id: 1, name: 'Milk'}), makeFood({id: 2, name: 'Eggs'}), makeFood({id: 3, name: 'Salt'})]
const counts = (id: number, over: Record<string, number> = {}) => ({id, protecting: 0, cascading: 0, nulling: 0, shopping: 0, ...over})
const slot = {inheritAttrs: false, template: '<div><slot /><slot name="actions" /></div>'}

async function mountOpen() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const w = mount(BatchDeleteDialog, {
        props: {model: 'Food', items: foods, modelValue: false},
        global: {plugins: [createPinia(), i18n, createTestRouter([])], stubs: {DialogShell: slot, SidePanel: {props: ['modelValue', 'useSheet', 'title'], template: '<div class="sheet" v-if="modelValue">{{ title }}<slot /></div>'}, DeleteAffectedList: true}},
    })
    await w.setProps({modelValue: true})
    await flushPromises()
    return w
}

describe('BatchDeleteDialog counts', () => {
    beforeEach(() => {
        resetApiMock()
        ;(apiMock as any).apiFoodDeleteSummaryList = vi.fn().mockResolvedValue([
            counts(1), counts(2, {cascading: 3, nulling: 1}), counts(3, {protecting: 2}),
        ])
        ;(apiMock as any).apiFoodDestroy = vi.fn().mockResolvedValue({})
    })

    const rows = (w: any) => w.findAll('.v-list-item')

    it('asks once for all the items, and says what each would touch', async () => {
        const w = await mountOpen()

        expect((apiMock as any).apiFoodDeleteSummaryList).toHaveBeenCalledExactlyOnceWith({ids: [1, 2, 3]})
        expect(rows(w)[0].find('[data-test="delete-counts"]').exists()).toBe(false)
        expect(rows(w)[1].get('[data-test="delete-counts"]').text()).toContain('DeleteCascadeCount')
        expect(rows(w)[1].get('[data-test="delete-counts"]').text()).toContain('DeleteChangeCount')
        expect(rows(w)[2].get('[data-test="delete-counts"]').text()).toContain('DeleteBlockedCount')
    })

    it('cannot tick or delete a blocked item', async () => {
        const w = await mountOpen()
        expect((rows(w)[2].get('input[type="checkbox"]').element as HTMLInputElement).disabled).toBe(true)
        expect((rows(w)[2].get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false)

        await w.findAll('button').find(b => b.text().includes('(2)'))!.trigger('click')
        await flushPromises()

        expect((apiMock as any).apiFoodDestroy.mock.calls.map((c: any) => c[0].id)).toEqual([1, 2])
    })

    it('opens what is affected in a sheet over the dialog, keeping the ticks', async () => {
        const w = await mountOpen()
        await rows(w)[0].get('input[type="checkbox"]').setValue(false)

        await rows(w)[1].get('[data-test="delete-counts"]').trigger('click')

        expect(w.get('.sheet').text()).toContain('Eggs')
        expect(w.findComponent(DeleteAffectedList).props()).toMatchObject({model: 'Food', itemId: 2})
        expect((rows(w)[0].get('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false)
    })
})

describe('BatchDeleteDialog when what would be deleted cannot be read', () => {
    beforeEach(() => {
        resetApiMock()
        ;(apiMock as any).apiFoodDeleteSummaryList = vi.fn().mockRejectedValue(new Error('offline'))
    })

    const deleteButton = (w: any) => w.findAll('button').find((b: any) => b.text().includes('(3)'))!

    it('cannot delete, and Retry asks again', async () => {
        const w = await mountOpen()
        expect(deleteButton(w).attributes('disabled')).toBeDefined()

        ;(apiMock as any).apiFoodDeleteSummaryList = vi.fn().mockResolvedValue([counts(1), counts(2), counts(3)])
        await w.findAll('button').find(b => b.text() === 'Retry')!.trigger('click')
        await flushPromises()

        expect(deleteButton(w).attributes('disabled')).toBeUndefined()
    })
})
