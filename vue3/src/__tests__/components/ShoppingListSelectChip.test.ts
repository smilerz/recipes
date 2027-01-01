/**
 * The List chip of the select bar: it chooses the lists the selected items are put on, with the same dropdown as the tabs (All, a checkbox per
 * list), then Create and Update.
 */
import {describe, expect, it} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {VListItem} from 'vuetify/components'
import ShoppingListSelectChip from '@/components/inputs/ShoppingListSelectChip.vue'
import TabSwitchMenu from '@/components/display/TabSwitchMenu.vue'

const lists = [{id: 5, name: 'Weekly'}, {id: 6, name: 'Party'}] as any

function mountChip(props: Record<string, any> = {}, footerStub = false) {
    return mount(ShoppingListSelectChip, {
        props: {shoppingLists: lists, ...props},
        attachTo: document.body,
        global: {
            plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})],
            stubs: {
                ModelEditDialog: {template: '<div class="stub-model-edit-dialog"/>'},
                ...(footerStub ? {TabSwitchMenu: {name: 'TabSwitchMenu', props: ['items', 'selectedIds', 'multiple', 'clearLabel'], template: '<div class="stub-menu"><slot name="footer"/></div>'}} : {}),
            },
        },
    })
}

describe('ShoppingListSelectChip', () => {
    it('says List, or the names of the chosen lists', async () => {
        const w = mountChip()
        expect(w.text()).toContain('List')

        await w.setProps({ids: [5, 6]})
        expect(w.text()).toContain('Weekly, Party')
        w.unmount()
    })

    it('uses the dropdown of the tabs: All, then a checkbox per list', async () => {
        const w = mountChip({ids: [5]})
        const menu = w.findComponent(TabSwitchMenu)

        expect(menu.props('clearLabel')).toBe('All')
        expect(menu.props('multiple')).toBe(true)
        expect(menu.props('items')).toEqual([{id: 5, name: 'Weekly'}, {id: 6, name: 'Party'}])
        expect(menu.props('selectedIds')).toEqual([5])
        expect(menu.props('noneId')).toBeUndefined()

        // they follow the lists and the choice it is given
        await w.setProps({shoppingLists: [{id: 7, name: 'Camping'}] as any, ids: [7]})
        expect(menu.props('items')).toEqual([{id: 7, name: 'Camping'}])
        expect(menu.props('selectedIds')).toEqual([7])
        w.unmount()
    })

    it('reports the lists that were chosen, as ids and as lists', async () => {
        const w = mountChip()

        w.findComponent(TabSwitchMenu).vm.$emit('select', [6])
        await w.vm.$nextTick()

        expect(w.emitted('update:ids')![0]).toEqual([[6]])
        expect((w.emitted('update:modelValue')!.at(-1) as any)[0].map((l: any) => l.name)).toEqual(['Party'])
        w.unmount()
    })

    it('has Create, and Update when asked, below the lists; Update says update and clears the choice', async () => {
        const w = mountChip({showUpdate: true, ids: [5]}, true)
        const items = w.findAllComponents(VListItem)

        expect(items.map(i => i.text())).toEqual(['Create', 'Update'])

        await items[1].trigger('click')
        expect(w.emitted('update')).toHaveLength(1)
        expect(w.emitted('update:ids')!.at(-1)).toEqual([[]])
        w.unmount()
    })

    it('has no Update unless asked, and no Create when it is told to hide it', () => {
        const w = mountChip({hideCreate: true}, true)

        expect(w.findAllComponents(VListItem).length).toBe(0)

        const plain = mountChip({}, true)
        expect(plain.findAllComponents(VListItem).map(i => i.text())).toEqual(['Create'])
        plain.unmount()
        w.unmount()
    })
})

describe('ShoppingListSelectChip in its open menu', () => {
    it('has Create and Update after the lists', async () => {
        const w = mountChip({showUpdate: true})

        await flushPromises()
        await w.find('.v-chip').trigger('click')
        await flushPromises()

        expect([...document.body.querySelectorAll('.v-list-item')].map(i => i.textContent!.trim())).toEqual(['All', 'Weekly', 'Party', 'Create', 'Update'])
        w.unmount()
    })

    it('leaves out an id that is set from outside and is none of the lists', async () => {
        const w = mountChip()

        await w.setProps({ids: [6, 99]})

        expect((w.emitted('update:modelValue')!.at(-1) as any)[0]).toEqual([{id: 6, name: 'Party'}])
        expect(w.text()).toBe('Party')
        w.unmount()
    })

    // on a phone the chip sits in the Actions menu among plain rows, so with `row` it is drawn as one
    it('is a chip by default', () => {
        const w = mountChip()

        expect(w.find('.v-chip').exists()).toBe(true)
        w.unmount()
    })

    it('is a list row that says the chosen lists with `row`, not a chip', async () => {
        const w = mountChip({row: true})

        expect(w.find('.v-chip').exists()).toBe(false)
        expect(w.find('.v-list-item').exists()).toBe(true)
        expect(w.text()).toContain('List')

        await w.setProps({ids: [5]})
        expect(w.text()).toContain('Weekly')
        w.unmount()
    })

    it('gives the lists of ids that are set from outside', async () => {
        const w = mountChip()

        await w.setProps({ids: [6]})

        expect((w.emitted('update:modelValue')!.at(-1) as any)[0]).toEqual([{id: 6, name: 'Party'}])
        w.unmount()
    })
})
