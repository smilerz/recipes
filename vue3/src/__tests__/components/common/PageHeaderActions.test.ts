/** The actions at the right of a page's head, the same on every page: the info toggle, the add button and the menu of the rest. */
import {describe, it, expect, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {VListItem} from 'vuetify/components'
import PageHeaderActions from '@/components/common/PageHeaderActions.vue'

const menu = (action = vi.fn()) => [
    {key: 'stock', label: 'StockUp', icon: '$pantry', action},
    {divider: true as const},
    {key: 'booking', label: 'InventoryBooking', icon: '$pantry', to: {name: 'InventoryBookingPage'}},
]

const mountActions = (options: Record<string, any>) => mount(PageHeaderActions, {
    ...options,
    global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})]},
})

describe('PageHeaderActions', () => {
    // one button for what is added and what else can be done: a page with both has a + that opens the menu, not a + and a ⋮ side by side
    it('has the info toggle and one + that opens the menu when the page has both an add and a menu', () => {
        const w = mountActions({props: {info: true, create: true, menu: menu()}})

        const order = w.findAll('[data-test="description-toggle"], [data-test="page-create"], [data-test="page-more"]').map(b => b.attributes('data-test'))
        expect(order).toEqual(['description-toggle', 'page-create'])
    })

    it('opens Add first in the + menu, then the tasks, and Add is what says create', async () => {
        const action = vi.fn()
        const w = mountActions({props: {create: true, menu: menu(action)}})

        await w.get('[data-test="page-create"]').trigger('click')
        await flushPromises()
        const items = w.findAllComponents(VListItem)

        expect(items.map(i => i.props('title'))).toEqual(['Add', 'StockUp', 'InventoryBooking'])
        expect(w.emitted('create')).toBeUndefined()

        await items[0].trigger('click')
        expect(w.emitted('create')).toHaveLength(1)
    })

    it('has only a ⋮ when the page has a menu and no add', () => {
        const w = mountActions({props: {menu: menu()}})

        expect(w.find('[data-test="page-create"]').exists()).toBe(false)
        expect(w.find('[data-test="page-more"]').exists()).toBe(true)
    })

    it('has only what the page asks for', () => {
        const w = mountActions({props: {create: true}})

        expect(w.find('[data-test="description-toggle"]').exists()).toBe(false)
        expect(w.find('[data-test="page-more"]').exists()).toBe(false)
        expect(w.find('[data-test="page-create"]').exists()).toBe(true)
    })

    it('says when add is pressed and opens or closes the info', async () => {
        const w = mountActions({props: {info: true, infoOpen: false, create: true}})

        await w.get('[data-test="page-create"]').trigger('click')
        await w.get('[data-test="description-toggle"]').trigger('click')

        expect(w.emitted('create')).toHaveLength(1)
        expect(w.emitted('update:infoOpen')![0]).toEqual([true])
    })

    it('lists the menu\'s tasks and links, with a divider, and runs a task when it is picked', async () => {
        const action = vi.fn()
        const w = mountActions({props: {menu: menu(action)}})

        await w.get('[data-test="page-more"]').trigger('click')
        await flushPromises()
        const items = w.findAllComponents(VListItem)

        expect(items.map(i => i.props('title'))).toEqual(['StockUp', 'InventoryBooking'])
        expect(items[1].props('to')).toEqual({name: 'InventoryBookingPage'})
        expect(w.findAllComponents({name: 'VDivider'}).length).toBe(1)

        await items[0].trigger('click')

        expect(action).toHaveBeenCalledTimes(1)
    })

    it('lets a page put its own add control in place of the plain button', () => {
        const w = mountActions({props: {create: true}, slots: {create: '<button class="own-create"/>'}})

        expect(w.find('.own-create').exists()).toBe(true)
        expect(w.find('[data-test="page-create"]').exists()).toBe(false)
    })
})
