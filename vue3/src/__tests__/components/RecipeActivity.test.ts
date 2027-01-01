/**
 * Regression coverage for RecipeActivity (E-10).
 *
 * The "Create cook log" button writes a new CookLog; the backend then
 * recalculates the Recipe.rating aggregate. The component must emit
 * `cookLogSaved` after a successful create so RecipeView can refetch and
 * refresh the displayed rating without a full page reload.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'
import {ref} from 'vue'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {makeRecipe, makeUserPreference} from '@/__tests__/factories'

vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_k: string, d: any) => ref(d)}))
const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({...(await imp<any>()), useMessageStore: () => ({addError, addPreparedMessage: vi.fn(), addMessage: vi.fn()})}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

import RecipeActivity from '@/components/display/RecipeActivity.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

function mountActivity() {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = {
                ...makeUserPreference(),
                user: {id: 1, displayName: 'Test User'},
                comments: true,
            } as any
            store.activeSpace = {id: 1} as any
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
    return mount(RecipeActivity, {
        props: {recipe: makeRecipe({id: 42}) as any, servings: 4},
        global: {
            plugins: [pinia, i18n, router],
            stubs: {
                'model-edit-dialog': {template: '<div/>'},
                'v-date-input': {template: '<input type="date" />'},
            },
        },
    })
}

describe('RecipeActivity (E-10)', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        addError.mockClear()
        apiMock.apiCookLogList.mockResolvedValue({results: [], next: null} as any)
    })

    it.each([
        ['first', 1],
        ['a later', 2],
    ])('reports a failure on %s page of the cook log and stops loading', async (_which, failing) => {
        const failure = new Error('offline')
        apiMock.apiCookLogList.mockReset()
        if (failing === 2) apiMock.apiCookLogList.mockResolvedValueOnce({results: [], next: 'page2'} as any)
        apiMock.apiCookLogList.mockRejectedValue(failure)

        const wrapper = mountActivity()
        await flushPromises()

        expect(addError.mock.calls).toEqual([[ErrorMessageType.FETCH_ERROR, failure]])
        // the card that shows the bar is not drawn without a signed-in user, so its flag is read
        expect((wrapper.vm as any).loading).toBe(false)
        wrapper.unmount()
    })

    it('emits cookLogSaved after a successful create', async () => {
        apiMock.apiCookLogCreate.mockResolvedValue({id: 1, rating: 5, createdBy: {id: 1, displayName: 'x'}})
        const w = mountActivity()
        await flushPromises()
        ;(w.vm as any).saveCookLog()
        await flushPromises()
        expect(w.emitted('cookLogSaved')).toBeTruthy()
        w.unmount()
    })

    // a rapid double-click on Create fired two apiCookLogCreate
    // requests (confirmed via API oracle: 2 duplicate CookLog rows from one double-click)
    // because the button had no guard against a second call while the first was still
    // in flight.
    it('does not fire a second create while the first is still in flight', async () => {
        let resolveCreate!: (v: any) => void
        apiMock.apiCookLogCreate.mockImplementation(() => new Promise(resolve => { resolveCreate = resolve }))
        const w = mountActivity()
        await flushPromises()

        ;(w.vm as any).saveCookLog()
        ;(w.vm as any).saveCookLog()
        await flushPromises()

        expect(apiMock.apiCookLogCreate).toHaveBeenCalledTimes(1)

        resolveCreate({id: 1, rating: 5, createdBy: {id: 1, displayName: 'x'}})
        await flushPromises()
        w.unmount()
    })
})

describe('RecipeActivity cook log list and form', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        addError.mockClear()
        apiMock.apiCookLogList.mockResolvedValue({results: [], next: null} as any)
    })

    const log = (id: number, day: number, comment: string) => ({id, comment, createdAt: new Date(2026, 0, day, 12), createdBy: {id: 9, displayName: 'Other'}})

    it('reads every page of the cook logs and shows them oldest first', async () => {
        apiMock.apiCookLogList.mockImplementation((async ({page}: any) => page === 1
            ? {results: [log(1, 20, 'third'), log(2, 5, 'first')], next: 'page2'}
            : {results: [log(3, 10, 'second')], next: null}) as any)
        const w = mountActivity()
        await flushPromises()

        expect(apiMock.apiCookLogList.mock.calls.map((c: any[]) => c[0])).toEqual([{recipe: 42, page: 1}, {recipe: 42, page: 2}])
        expect(w.findAll('.v-list-item').map(i => i.get('.v-list-item__content > span').text())).toEqual(['first', 'second', 'third'])
        expect(w.find('.v-card--loading').exists()).toBe(false)
        w.unmount()
    })

    it('reports a failed create, keeps what was typed and can be tried again', async () => {
        const failure = new Error('boom')
        apiMock.apiCookLogCreate.mockRejectedValue(failure)
        const w = mountActivity()
        await flushPromises()
        useUserPreferenceStore().isAuthenticated = true
        await flushPromises()
        await w.get('textarea').setValue('too salty')

        const create = w.findAll('button').find(b => b.text() === 'Create')!
        await create.trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalledWith('CREATE_ERROR', failure)
        expect(w.emitted('cookLogSaved')).toBeUndefined()
        expect((w.get('textarea').element as HTMLTextAreaElement).value).toBe('too salty')
        expect(create.attributes('disabled')).toBeUndefined()
        await create.trigger('click')
        await flushPromises()
        expect(apiMock.apiCookLogCreate).toHaveBeenCalledTimes(2)
        w.unmount()
    })

    it('follows the servings of the recipe page into the form', async () => {
        apiMock.apiCookLogCreate.mockResolvedValue({id: 1, createdBy: {id: 1, displayName: 'x'}})
        const w = mountActivity()
        await flushPromises()

        await w.setProps({servings: 6})
        ;(w.vm as any).saveCookLog()
        await flushPromises()

        expect((apiMock.apiCookLogCreate.mock.calls[0] as any)[0].cookLog).toMatchObject({servings: 6, recipe: 42})
        w.unmount()
    })
})
