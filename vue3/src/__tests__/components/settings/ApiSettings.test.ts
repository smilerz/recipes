/**
 * The API settings page: every token named by what it is for and what it can do, with the scopes defined, and a way to replace the
 * two kinds of link (the calendar feed and the bookmarklet).
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import en from '@/locales/en.json'
import {apiMock, resetApiMock} from '../../api-mock'

const addError = vi.fn()
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError}),
}))
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
}))
vi.mock('@/composables/useDjangoUrls.ts', () => ({useDjangoUrls: () => ({getDjangoUrl: (p: string) => p, getFullUrl: (p: string) => p})}))

import ApiSettings from '@/components/settings/ApiSettings.vue'

const DAY = 24 * 60 * 60 * 1000
const tokenOf = (id: number, scope: string, over: Record<string, any> = {}) => ({id, scope, token: `tda_${id}`, created: new Date(Date.now() - 3 * DAY), expires: new Date(Date.now() + 700 * DAY), ...over})

// stands in for the "Rotate token" control: it only has to ask for a replacement
const LinkStub = defineComponent({name: 'LinkTokenDetails', props: ['created', 'expires', 'loading'], emits: ['rotate'], template: '<button class="stub-new-link" @click="$emit(\'rotate\', 3)"/>'})

async function mountPage(tokens: any[]) {
    apiMock.apiAccessTokenList.mockResolvedValue(tokens)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(ApiSettings, {global: {plugins: [i18n], stubs: {ModelEditDialog: true, DatabaseLinkCol: true, LinkTokenDetails: LinkStub}}})
    await flushPromises()
    return wrapper
}

describe('ApiSettings', () => {
    beforeEach(() => { resetApiMock(); addError.mockClear() })

    it('names each token by what it is for, and lists the scopes of an API token', async () => {
        const w = await mountPage([tokenOf(1, 'mealplan'), tokenOf(2, 'bookmarklet'), tokenOf(3, 'read write')])
        const rows = w.findAll('[data-test="token-row"]')

        expect(rows[0].text()).toContain('Calendar feed')
        expect(rows[1].text()).toContain('Bookmarklet')
        expect(rows[2].text()).toContain('API token')
        expect(rows[2].text()).toContain('Read, Write')
    })

    it('does not repeat what a scope allows on every token: that is in the help', async () => {
        const w = await mountPage([tokenOf(1, 'mealplan'), tokenOf(2, 'bookmarklet'), tokenOf(3, 'read write')])

        for (const row of w.findAll('[data-test="token-row"]')) {
            expect(row.text()).not.toContain(en.TokenScopeMealplanHelp)
            expect(row.text()).not.toContain(en.TokenScopeBookmarkletHelp)
        }
    })

    it('keeps the page short: the long explanations are behind a help button, not on the page', async () => {
        const w = await mountPage([])

        expect(w.find('[data-test="api-help"]').exists()).toBe(true)
        expect(w.text()).not.toContain('Authorization: Bearer')
        expect(w.text()).not.toContain(en.TokenScopeMealplanHelp)
        expect(w.text()).not.toContain(en.TokenRotateHelp)
    })

    it('can replace a calendar feed or a bookmarklet, not an API token', async () => {
        const w = await mountPage([tokenOf(1, 'mealplan'), tokenOf(2, 'bookmarklet'), tokenOf(3, 'read write')])
        const rows = w.findAll('[data-test="token-row"]')

        expect(rows[0].find('.stub-new-link').exists()).toBe(true)
        expect(rows[1].find('.stub-new-link').exists()).toBe(true)
        expect(rows[2].find('.stub-new-link').exists()).toBe(false)
    })

    it('replaces the token, keeping the old one for the days chosen, and shows the new list', async () => {
        const w = await mountPage([tokenOf(1, 'mealplan')])
        apiMock.apiAccessTokenRotateCreate.mockResolvedValue(tokenOf(9, 'mealplan'))
        apiMock.apiAccessTokenList.mockResolvedValue([tokenOf(9, 'mealplan')])

        await w.find('.stub-new-link').trigger('click')
        await flushPromises()

        expect(apiMock.apiAccessTokenRotateCreate).toHaveBeenCalledWith({id: 1, accessTokenRotate: {graceDays: 3}})
        expect(w.find('[data-test="token-row"]').text()).toContain('tda_9')
    })

    it('says so when the token could not be replaced, and keeps the list as it was', async () => {
        const w = await mountPage([tokenOf(1, 'mealplan')])
        apiMock.apiAccessTokenRotateCreate.mockRejectedValue(new Error('nope'))
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})

        await w.find('.stub-new-link').trigger('click')
        await flushPromises()

        expect(addError).toHaveBeenCalled()
        expect(w.find('[data-test="token-row"]').text()).toContain('tda_1')
        error.mockRestore()
    })

    it('says which token is the old one that is being rotated, and when it stops working', async () => {
        const stops = new Date(Date.now() + 6 * DAY)
        const w = await mountPage([tokenOf(9, 'mealplan'), tokenOf(1, 'mealplan', {created: new Date(Date.now() - 9 * DAY), expires: stops})])
        const rows = w.findAll('[data-test="token-row"]')

        expect(rows[0].find('[data-test="old-link"]').exists()).toBe(false)
        expect(rows[0].find('.stub-new-link').exists()).toBe(true)
        expect(rows[1].find('[data-test="old-link"]').text()).toContain('Old token')
        expect(rows[1].find('[data-test="old-link"]').text()).toMatch(/\d{4}/)
    })

    it('does not offer to rotate an old token that is being replaced', async () => {
        const w = await mountPage([tokenOf(9, 'mealplan'), tokenOf(1, 'mealplan', {created: new Date(Date.now() - 9 * DAY), expires: new Date(Date.now() + 6 * DAY)})])

        expect(w.findAll('[data-test="token-row"]')[1].find('.stub-new-link').exists()).toBe(false)
    })

    it('keeps the calendar feed and the bookmarklet apart: one of each is not an old link', async () => {
        const w = await mountPage([tokenOf(1, 'mealplan'), tokenOf(2, 'bookmarklet')])

        expect(w.findAll('[data-test="old-link"]')).toHaveLength(0)
    })

    it('marks a token that has expired', async () => {
        const w = await mountPage([tokenOf(4, 'read', {expires: new Date(Date.now() - DAY)})])

        expect(w.find('[data-test="token-row"]').text()).toContain('Expired')
    })
})

describe('ApiSettings dialogs, help and failures', () => {
    beforeEach(() => { resetApiMock(); addError.mockClear() })

    const dialogs = (w: any) => w.findAllComponents({name: 'ModelEditDialog'})

    it('reloads the list after a token was created', async () => {
        const w = await mountPage([])
        apiMock.apiAccessTokenList.mockResolvedValue([tokenOf(5, 'read')])
        const create = dialogs(w)[0]
        expect(create.props('model')).toBe('AccessToken')

        create.vm.$emit('create')
        await flushPromises()

        expect(w.findAll('[data-test="token-row"]').map(r => r.find('code').text())).toEqual(['tda_5'])
        w.unmount()
    })

    it('gives each row dialog its own token and reloads after a delete', async () => {
        const w = await mountPage([tokenOf(1, 'read'), tokenOf(2, 'write')])
        const rowDialogs = dialogs(w).slice(1)
        expect(rowDialogs.map((d: any) => (d.props('item') as any).id)).toEqual([1, 2])
        apiMock.apiAccessTokenList.mockResolvedValue([tokenOf(2, 'write')])

        rowDialogs[0].vm.$emit('delete')
        await flushPromises()

        expect(w.findAll('[data-test="token-row"]').map(r => r.find('code').text())).toEqual(['tda_2'])
        w.unmount()
    })

    it('says so when the tokens could not be loaded', async () => {
        const failure = new Error('down')
        apiMock.apiAccessTokenList.mockRejectedValue(failure)
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en}, missingWarn: false, fallbackWarn: false})
        const w = mount(ApiSettings, {global: {plugins: [i18n], stubs: {ModelEditDialog: true, DatabaseLinkCol: true, LinkTokenDetails: LinkStub}}})
        await flushPromises()

        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
        expect(w.findAll('[data-test="token-row"]')).toHaveLength(0)
        w.unmount()
    })

    // the other half of "keeps the page short": the explanations exist, behind the button
    it('shows the explanations once the help button is pressed', async () => {
        const w = await mountPage([])
        expect(document.body.textContent).not.toContain(en.TokenRotateHelp)

        await w.get('[data-test="api-help"]').trigger('click')
        await flushPromises()

        expect(document.body.textContent).toContain(en.TokenRotateHelp)
        expect(document.body.textContent).toContain(en.TokenScopeMealplanHelp)
        w.unmount()
        document.body.innerHTML = ''
    })
})
