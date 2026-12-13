/** A cook log filled in and not yet created is unsaved input: leaving the page asks first, as settings and editors do. */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'
import {defineComponent, h, ref} from 'vue'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeRecipe, makeUserPreference} from '@/__tests__/factories'

const guards: Array<() => unknown> = []
vi.mock('vue-router', async (imp) => ({...(await imp<any>()), onBeforeRouteLeave: (fn: () => unknown) => { guards.push(fn) }, onBeforeRouteUpdate: () => {}}))
vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_k: string, d: any) => ref(d)}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

import RecipeActivity from '@/components/display/RecipeActivity.vue'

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
                ActionConfirmDialog: ConfirmStub,
            },
        },
    })
}

const open = vi.fn(() => Promise.resolve(false))
const ConfirmStub = defineComponent({name: 'ActionConfirmDialog', setup(_, {expose}) { expose({open}); return () => h('div') }})

describe('RecipeActivity leaving with a cook log not yet created', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiCookLogList.mockResolvedValue({results: [], next: null} as any)
        guards.length = 0
        open.mockClear()
    })

    it('does not ask while the form is as it started', async () => {
        const w = mountActivity()
        await flushPromises()
        expect(await guards[0]!()).toBe(true)
        expect(open).not.toHaveBeenCalled()
        w.unmount()
    })

    it('asks once a rating is given, and stays on a no', async () => {
        const w = mountActivity()
        await flushPromises()
        ;(w.vm as any).newCookLog.rating = 4
        await flushPromises()
        expect(await guards[0]!()).toBe(false)
        expect(open).toHaveBeenCalled()
        w.unmount()
    })

    it('does not ask after the cook log was created', async () => {
        apiMock.apiCookLogCreate.mockResolvedValue({id: 1, createdBy: {id: 1, displayName: 'x'}})
        const w = mountActivity()
        await flushPromises()
        ;(w.vm as any).newCookLog.comment = 'good'
        ;(w.vm as any).saveCookLog()
        await flushPromises()
        expect(await guards[0]!()).toBe(true)
        w.unmount()
    })
})
