/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first).
 * SyncDialog: import the recipes of a synced folder and show the outcome of that run.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {DateTime} from 'luxon'
import {createMemoryHistory, createRouter} from 'vue-router'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
const addError = vi.hoisted(() => vi.fn())
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError})}))

import SyncDialog from '@/components/dialogs/SyncDialog.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})
const SYNC = {id: 3, path: '/recipes'}
const LOG = (over: Record<string, any> = {}) => ({status: 'SUCCESS', msg: 'Imported 4 recipes', createdAt: new Date(2026, 0, 5, 10, 30), ...over})

function mountDialog(props: Record<string, unknown> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}, {path: '/list/:model', name: 'ModelListPage', component: {template: '<div/>'}}]})
    return mount(SyncDialog, {props: {sync: SYNC as any, modelValue: true, ...props}, global: {plugins: [i18n, router], stubs: {VDialog: OpenDialog}}})
}

const button = (wrapper: ReturnType<typeof mountDialog>, text: string) => wrapper.findAll('.v-btn').find(b => b.text() === text)

describe('SyncDialog', () => {
    beforeEach(() => { resetApiMock(); addError.mockClear(); apiMock.apiSyncQuerySyncedFolderCreate = vi.fn() })

    it('offers only Import before the folder has been synced', () => {
        const wrapper = mountDialog()

        expect(button(wrapper, 'Import')).toBeDefined()
        expect(button(wrapper, 'View')).toBeUndefined()
        expect(wrapper.find('textarea').exists()).toBe(false)
        expect(wrapper.find('.v-chip').exists()).toBe(false)
        expect(wrapper.findAll('.v-card-actions .v-btn').map(b => b.text())).toEqual(['Cancel', 'Import'])
        expect(apiMock.apiSyncQuerySyncedFolderCreate).not.toHaveBeenCalled()
    })

    it('imports the synced folder it was given', async () => {
        apiMock.apiSyncQuerySyncedFolderCreate.mockResolvedValue(LOG())
        const wrapper = mountDialog()

        await button(wrapper, 'Import')!.trigger('click')
        await flushPromises()

        expect(apiMock.apiSyncQuerySyncedFolderCreate).toHaveBeenCalledWith({id: 3, sync: SYNC})
    })

    it('shows the successful result and swaps Import for a link to the imported recipes', async () => {
        apiMock.apiSyncQuerySyncedFolderCreate.mockResolvedValue(LOG())
        const wrapper = mountDialog()

        await button(wrapper, 'Import')!.trigger('click')
        await flushPromises()

        expect(wrapper.find('.v-chip').text()).toBe('Success')
        expect((wrapper.find('textarea').element as HTMLTextAreaElement).value).toBe('Imported 4 recipes')
        expect(button(wrapper, 'Import')).toBeUndefined()
        expect(button(wrapper, 'View')!.attributes('href')).toContain('/list/RecipeImport')
    })

    it('flags a run that did not succeed as an error', async () => {
        apiMock.apiSyncQuerySyncedFolderCreate.mockResolvedValue(LOG({status: 'FAILURE', msg: 'Folder unreachable'}))
        const wrapper = mountDialog()

        await button(wrapper, 'Import')!.trigger('click')
        await flushPromises()

        expect(wrapper.find('.v-chip').text()).toBe('Error')
        expect((wrapper.find('textarea').element as HTMLTextAreaElement).value).toBe('Folder unreachable')
    })

    it('reports a request that failed and keeps Import available', async () => {
        const failure = new Error('nope')
        apiMock.apiSyncQuerySyncedFolderCreate.mockRejectedValue(failure)
        const wrapper = mountDialog()

        await button(wrapper, 'Import')!.trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.UPDATE_ERROR, failure)
        expect(button(wrapper, 'Import')).toBeDefined()
    })

    it('forgets the previous result when it is opened again', async () => {
        apiMock.apiSyncQuerySyncedFolderCreate.mockResolvedValue(LOG())
        const wrapper = mountDialog()
        await button(wrapper, 'Import')!.trigger('click')
        await flushPromises()

        await wrapper.setProps({modelValue: false})
        await wrapper.setProps({modelValue: true})

        expect(button(wrapper, 'Import')).toBeDefined()
        expect(wrapper.find('textarea').exists()).toBe(false)
    })

    it('asks the parent to close when the parent controls it, and closes itself when not', async () => {
        const controlled = mountDialog()
        await controlled.find('.v-card button').trigger('click')
        expect(controlled.emitted('update:modelValue')?.at(-1)).toEqual([false])

        const standalone = mountDialog({modelValue: undefined})
        await standalone.find('.v-card button').trigger('click')
        expect(standalone.emitted('update:modelValue')).toBeUndefined()
    })

    it('opens from the element around it, unless its parent opens it through the model', () => {
        const activatorOf = (props: Record<string, unknown>) => (mountDialog(props).findComponent(OpenDialog).vm as any).$attrs.activator

        expect(activatorOf({})).toBe('parent')
        expect(activatorOf({activator: 'model'})).toBeUndefined()
    })

    it('says under the result when that run was made', async () => {
        const createdAt = new Date(2025, 10, 23, 16, 45)
        apiMock.apiSyncQuerySyncedFolderCreate.mockResolvedValue(LOG({createdAt}))
        const wrapper = mountDialog()

        await button(wrapper, 'Import')!.trigger('click')
        await flushPromises()

        expect(wrapper.find('.v-messages').text()).toBe(DateTime.fromJSDate(createdAt).toLocaleString(DateTime.DATETIME_SHORT))
    })

    it('shows that it is working until the import has finished', async () => {
        let finish: (log: unknown) => void = () => {}
        apiMock.apiSyncQuerySyncedFolderCreate.mockReturnValue(new Promise(resolve => { finish = resolve }))
        const wrapper = mountDialog()

        await button(wrapper, 'Import')!.trigger('click')
        expect(wrapper.find('.v-progress-circular').exists()).toBe(true)

        finish(LOG())
        await flushPromises()
        expect(wrapper.find('.v-progress-circular').exists()).toBe(false)
    })

    it('stops showing that it is working when the import fails', async () => {
        apiMock.apiSyncQuerySyncedFolderCreate.mockRejectedValue(new Error('nope'))
        const wrapper = mountDialog()

        await button(wrapper, 'Import')!.trigger('click')
        await flushPromises()

        expect(wrapper.find('.v-progress-circular').exists()).toBe(false)
        expect(button(wrapper, 'Import')).toBeDefined()
    })
})
