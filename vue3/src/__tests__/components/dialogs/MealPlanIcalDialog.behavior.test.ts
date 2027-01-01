/**
 * The calendar feed dialog: the link a calendar app subscribes to, its token's dates, and a way to replace it.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '../../api-mock'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))
const addError = vi.fn()
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError}),
}))
vi.mock('@/composables/useDjangoUrls.ts', () => ({useDjangoUrls: () => ({getFullUrl: (path: string) => `https://tandoor.test${path}`})}))

import MealPlanIcalDialog from '@/components/dialogs/MealPlanIcalDialog.vue'
import en from '@/locales/en.json'

const DAY = 24 * 60 * 60 * 1000
const tokenOf = (id: number, over: Record<string, any> = {}) => ({id, scope: 'mealplan', token: `tda_${id}`, created: new Date(Date.now() - 5 * DAY), expires: new Date(Date.now() + 900 * DAY), ...over})

// the dialog's content is teleported when it opens; here it only has to render
const OpenDialog = defineComponent({setup(_, {slots}) { return () => h('div', slots.default?.()) }})
const DetailsStub = defineComponent({emits: ['rotate'], props: ['created', 'expires', 'loading'], setup(_, {emit}) {
    return () => h('button', {'data-test': 'stub-rotate', onClick: () => emit('rotate', 3)})
}})

async function mountDialog(props: Record<string, unknown> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(MealPlanIcalDialog, {props, global: {plugins: [i18n], stubs: {VDialog: OpenDialog, LinkTokenDetails: DetailsStub, BtnCopy: true}}})
    await flushPromises()
    return wrapper
}

describe('MealPlanIcalDialog', () => {
    beforeEach(() => { resetApiMock(); addError.mockClear() })

    it('builds the feed link from the current token', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([tokenOf(1)])

        const wrapper = await mountDialog()

        expect((wrapper.find('input').element as HTMLInputElement).value).toBe('https://tandoor.test/api/meal-plan/ical/?access_token=tda_1')
    })

    it('shows the new link once it has been replaced', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([tokenOf(1)])
        apiMock.apiAccessTokenRotateCreate.mockResolvedValue(tokenOf(2))
        const wrapper = await mountDialog()

        await wrapper.find('[data-test="stub-rotate"]').trigger('click')
        await flushPromises()

        expect(apiMock.apiAccessTokenRotateCreate).toHaveBeenCalledWith({id: 1, accessTokenRotate: {graceDays: 3}})
        expect((wrapper.find('input').element as HTMLInputElement).value).toContain('access_token=tda_2')
    })

    it('closes from its Close button by telling the parent, which owns whether it is open', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([tokenOf(1)])
        const wrapper = await mountDialog({modelValue: true})

        await wrapper.findAll('button').find(button => button.text() === 'Close')!.trigger('click')

        expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([false])
    })

    it('says so when the link could not be loaded', async () => {
        apiMock.apiAccessTokenList.mockRejectedValue(new Error('nope'))
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})

        await mountDialog()

        expect(addError).toHaveBeenCalled()
        error.mockRestore()
    })

    it('says so when the link could not be replaced, and keeps the old one', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([tokenOf(1)])
        apiMock.apiAccessTokenRotateCreate.mockRejectedValue(new Error('nope'))
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        const wrapper = await mountDialog()

        await wrapper.find('[data-test="stub-rotate"]').trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalled()
        expect((wrapper.find('input').element as HTMLInputElement).value).toContain('access_token=tda_1')
        error.mockRestore()
    })

    it('is titled "Calendar feed" and explains the feed, in the English a user reads', async () => {
        apiMock.apiAccessTokenList.mockResolvedValue([tokenOf(1)])
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en}, missingWarn: false, fallbackWarn: false})
        const wrapper = mount(MealPlanIcalDialog, {global: {plugins: [i18n], stubs: {VDialog: OpenDialog, LinkTokenDetails: DetailsStub, BtnCopy: true}}})
        await flushPromises()

        expect(wrapper.get('.v-card-title .text-truncate').text()).toBe('Calendar feed')
        expect(wrapper.get('.v-card-text p').text()).toBe('Use the following URL to synchronize your meal plan with your calendar.')
        // "Calendar" alone is the meal plan's view toggle: the feed is never called by that name
        expect(wrapper.text()).toContain('Calendar URL')
        expect(wrapper.text()).not.toMatch(/Calendar(?! feed| URL)/)
    })
})
