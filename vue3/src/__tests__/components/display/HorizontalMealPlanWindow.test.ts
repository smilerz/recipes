/**
 * HorizontalMealPlanWindow: the four days from today, each with the plans that cover it.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'
import {DateTime} from 'luxon'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeMealPlan} from '@/__tests__/factories'
import {setTestDisplay} from '@/__tests__/testDisplay'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))

import HorizontalMealPlanWindow from '@/components/display/HorizontalMealPlanWindow.vue'
import {useMessageStore} from '@/stores/MessageStore'

describe('HorizontalMealPlanWindow', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('lists a plan under each day it covers, among four days starting today', async () => {
        const today = DateTime.now().startOf('day').plus({hours: 12})
        const plan = makeMealPlan({id: 5, recipe: undefined, title: 'Picnic', fromDate: today.plus({days: 1}).toJSDate(), toDate: today.plus({days: 2}).toJSDate()})
        apiMock.apiMealPlanList.mockResolvedValue({results: [plan], next: null})
        setTestDisplay({mobileBreakpoint: 0})
        const wrapper = mount(HorizontalMealPlanWindow, {
            global: {
                plugins: [
                    createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}),
                    createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]}),
                ],
                stubs: {ModelEditDialog: true},
            },
        })
        await flushPromises()

        const covered = wrapper.findAll('.v-window-item .v-list').map(list => list.text().includes('Picnic'))
        expect(covered).toEqual([false, true, true, false])
        expect(wrapper.text()).toContain(today.toLocaleString({weekday: 'short', month: '2-digit', day: '2-digit', year: '2-digit'}))
    })

    it('says when the plan could not be loaded, and Retry asks again', async () => {
        const today = DateTime.now().startOf('day').plus({hours: 12})
        apiMock.apiMealPlanList.mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValue({results: [makeMealPlan({id: 5, recipe: undefined, title: 'Picnic', fromDate: today.toJSDate(), toDate: today.toJSDate()})], next: null})
        setTestDisplay({mobileBreakpoint: 0})
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        // the app has made the message store long before a load can fail; it is made from within a setup
        mount({setup() { useMessageStore() }, template: '<div/>'}, {global: {plugins: [i18n]}})
        const wrapper = mount(HorizontalMealPlanWindow, {
            global: {
                plugins: [
                    i18n,
                    createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]}),
                ],
                stubs: {ModelEditDialog: true},
            },
        })
        await flushPromises()
        const retry = () => wrapper.findAll('button').find(b => b.text() === 'Retry')
        expect(retry()).toBeDefined()

        await retry()!.trigger('click')
        await flushPromises()

        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
        expect(retry()).toBeUndefined()
        expect(wrapper.text()).toContain('Picnic')
    })
})
