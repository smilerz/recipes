/** What deleting one item would touch: what blocks it, what goes with it and what changes, each paged. */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {nextTick} from 'vue'
import {createPinia, setActivePinia} from 'pinia'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

// the real store asks for translations the first time it is used, which only works inside a component's setup
const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError})}))

import DeleteAffectedList from '@/components/display/DeleteAffectedList.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

const page = (names: string[], count = names.length) => ({results: names.map((name, i) => ({id: i + 1, model: 'MealPlan', name})), count})

describe('DeleteAffectedList', () => {
    beforeEach(() => {
        resetApiMock()
        ;(apiMock as any).apiFoodProtectingList = vi.fn().mockResolvedValue(page([]))
        ;(apiMock as any).apiFoodCascadingList = vi.fn().mockResolvedValue(page(['Lunch'], 30))
        ;(apiMock as any).apiFoodNullingList = vi.fn().mockResolvedValue(page(['Stew']))
    })

    it('lists only the kinds that have something, and pages each', async () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const w = mount(DeleteAffectedList, {props: {model: 'Food', itemId: 2}, global: {plugins: [createPinia(), i18n]}})
        await flushPromises()

        expect(w.find('[data-test="affected-protecting"]').exists()).toBe(false)
        expect(w.get('[data-test="affected-cascading"]').text()).toContain('Lunch')
        expect(w.get('[data-test="affected-nulling"]').text()).toContain('Stew')

        await w.get('[data-test="affected-cascading"] [data-test="page-next"]').trigger('click')
        await flushPromises()

        expect((apiMock as any).apiFoodCascadingList.mock.calls.at(-1)[0]).toMatchObject({id: 2, page: 2, pageSize: 10})
    })
})

describe('DeleteAffectedList — blocking entries and failures', () => {
    const list = (name: string) => (apiMock as any)[name]
    const mountList = () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const pinia = createPinia()
        setActivePinia(pinia)
        return mount(DeleteAffectedList, {props: {model: 'Food', itemId: 2}, global: {plugins: [pinia, i18n]}})
    }

    beforeEach(() => {
        resetApiMock()
        ;(apiMock as any).apiFoodProtectingList = vi.fn().mockResolvedValue(page(['Soup', 'Bread']))
        ;(apiMock as any).apiFoodCascadingList = vi.fn().mockResolvedValue(page(['Lunch'], 10))
        ;(apiMock as any).apiFoodNullingList = vi.fn().mockResolvedValue(page([]))
    })

    it('lists what blocks the delete, with how many, and pages only past ten', async () => {
        const w = mountList()
        await flushPromises()

        const blocking = w.get('[data-test="affected-protecting"]')
        expect(blocking.get('.v-list-subheader').text()).toBe('Blocking (2)')
        expect(blocking.findAll('.v-list-item-title').map(t => t.text())).toEqual(['Soup', 'Bread'])
        expect(w.get('[data-test="affected-cascading"] .v-list-subheader').text()).toBe('Cascading (10)')
        expect(w.find('[data-test="page-next"]').exists()).toBe(false)
        expect(w.find('[data-test="affected-nulling"]').exists()).toBe(false)
        for (const name of ['apiFoodProtectingList', 'apiFoodCascadingList', 'apiFoodNullingList']) {
            expect(list(name).mock.calls).toEqual([[expect.objectContaining({id: 2, page: 1, pageSize: 10, cache: false})]])
        }
        w.unmount()
    })

    it('reports a list that could not be fetched, still shows the others and stops loading', async () => {
        const failure = new Error('offline')
        ;(apiMock as any).apiFoodProtectingList = vi.fn().mockRejectedValue(failure)
        addError.mockClear()
        const w = mountList()
        await nextTick()
        expect(w.find('.v-progress-linear').exists()).toBe(true)
        await flushPromises()

        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        expect(w.get('[data-test="affected-cascading"]').text()).toContain('Lunch')
        expect(w.find('.v-progress-linear').exists()).toBe(false)
        w.unmount()
    })
})
