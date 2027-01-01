/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first).
 * RecipeShareDialog: fetches a share link when it opens, shows it for copying and hands it to the device's share sheet.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))
const addError = vi.hoisted(() => vi.fn())
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError})}))

import RecipeShareDialog from '@/components/dialogs/RecipeShareDialog.vue'
import {ErrorMessageType} from '@/stores/MessageStore'

const OpenDialog = defineComponent({inheritAttrs: false, setup(_, {slots}) { return () => h('div', slots.default?.()) }})
const LINK = 'https://tandoor.test/share/abc'

async function mountOpenDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(RecipeShareDialog, {
        props: {recipe: {id: 7, name: 'Soup'} as any, modelValue: false},
        global: {plugins: [i18n], stubs: {VDialog: OpenDialog, BtnCopy: true}},
    })
    await wrapper.setProps({modelValue: true})
    await flushPromises()
    return wrapper
}

const button = (wrapper: Awaited<ReturnType<typeof mountOpenDialog>>, text: string) => wrapper.findAll('button').find(b => b.text() === text)!

describe('RecipeShareDialog', () => {
    const share = vi.fn()
    beforeEach(() => {
        resetApiMock(); addError.mockClear(); share.mockReset(); apiMock.apiShareLinkRetrieve = vi.fn()
        Object.defineProperty(navigator, 'share', {value: share, configurable: true, writable: true})
    })
    afterEach(() => { delete (navigator as any).share })

    it('does not ask for a link until the dialog is opened', async () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        mount(RecipeShareDialog, {props: {recipe: {id: 7, name: 'Soup'} as any, modelValue: false}, global: {plugins: [i18n], stubs: {VDialog: OpenDialog, BtnCopy: true}}})
        await flushPromises()

        expect(apiMock.apiShareLinkRetrieve).not.toHaveBeenCalled()
    })

    it('fetches the recipe share link on open and shows it under the recipe name', async () => {
        apiMock.apiShareLinkRetrieve = vi.fn().mockResolvedValue({link: LINK})

        const wrapper = await mountOpenDialog()

        expect(apiMock.apiShareLinkRetrieve).toHaveBeenCalledWith({id: 7})
        expect((wrapper.find('input').element as HTMLInputElement).value).toBe(LINK)
        expect(wrapper.text()).toContain('Soup')
    })

    it('hands the recipe name and link to the share sheet', async () => {
        apiMock.apiShareLinkRetrieve = vi.fn().mockResolvedValue({link: LINK})
        const wrapper = await mountOpenDialog()

        await button(wrapper, 'Share').trigger('click')

        expect(share).toHaveBeenCalledWith({title: 'Soup', text: expect.stringContaining('Soup'), url: LINK})
    })

    it('has no Share button where the device has no share sheet, the link is still there to copy', async () => {
        delete (navigator as any).share
        apiMock.apiShareLinkRetrieve = vi.fn().mockResolvedValue({link: LINK})

        const wrapper = await mountOpenDialog()

        expect(button(wrapper, 'Share')).toBeUndefined()
        expect((wrapper.find('input').element as HTMLInputElement).value).toBe(LINK)
    })

    it('takes a share sheet that was closed without sharing as no error', async () => {
        apiMock.apiShareLinkRetrieve = vi.fn().mockResolvedValue({link: LINK})
        const rejection = Promise.reject(new DOMException('Share canceled', 'AbortError'))
        const handled = vi.spyOn(rejection, 'catch')
        rejection.then(undefined, () => {})
        share.mockReturnValue(rejection)
        const wrapper = await mountOpenDialog()

        await button(wrapper, 'Share').trigger('click')
        await flushPromises()

        expect(handled).toHaveBeenCalled()
        expect(addError).not.toHaveBeenCalled()
    })

    it('closes from its Close button', async () => {
        apiMock.apiShareLinkRetrieve = vi.fn().mockResolvedValue({link: LINK})
        const wrapper = await mountOpenDialog()

        await button(wrapper, 'Close').trigger('click')

        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
    })

    it('reports a link that could not be created', async () => {
        const failure = new Error('nope')
        apiMock.apiShareLinkRetrieve = vi.fn().mockRejectedValue(failure)

        const wrapper = await mountOpenDialog()

        expect(addError).toHaveBeenCalledWith(ErrorMessageType.CREATE_ERROR, failure)
        expect((wrapper.find('input').element as HTMLInputElement).value).toBe('')
    })
})
