/**
 * On a phone the select bar's List and Category choices sit in the Actions menu among plain rows (Postpone, Double, ...). As outlined
 * chips they did not line up with those rows, so with `row` they are drawn as a menu row: icon, label, caret.
 */
import {describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import CategorySelectChip from '@/components/inputs/CategorySelectChip.vue'
import ShoppingListSelectChip from '@/components/inputs/ShoppingListSelectChip.vue'

const plugins = [createI18n({legacy: false, locale: 'en', messages: {en: {Category: 'Category', List: 'List'}}, missingWarn: false, fallbackWarn: false})]
const stubs = {ModelEditDialog: {template: '<div/>'}}

describe('List and Category choices as a menu row', () => {
    it('are chips by default', () => {
        const category = mount(CategorySelectChip, {props: {categories: []}, global: {plugins, stubs}})
        const list = mount(ShoppingListSelectChip, {props: {shoppingLists: []}, global: {plugins, stubs}})

        expect(category.find('.v-chip').exists()).toBe(true)
        expect(list.find('.v-chip').exists()).toBe(true)
    })

    it('Category is a list row with its label, not a chip', () => {
        const w = mount(CategorySelectChip, {props: {categories: [], row: true}, global: {plugins, stubs}})

        expect(w.find('.v-chip').exists()).toBe(false)
        expect(w.find('.v-list-item').exists()).toBe(true)
        expect(w.text()).toContain('Category')
    })

    it('List is a list row that says the chosen lists, not a chip', async () => {
        const w = mount(ShoppingListSelectChip, {props: {shoppingLists: [{id: 5, name: 'Weekly'}] as any, row: true}, global: {plugins, stubs}})
        expect(w.find('.v-chip').exists()).toBe(false)
        expect(w.find('.v-list-item').exists()).toBe(true)
        expect(w.text()).toContain('List')

        await w.setProps({ids: [5]})
        expect(w.text()).toContain('Weekly')
    })

    it.each([false, true])('Category reports the category that was chosen (row: %s)', async (row) => {
        const categories = [{id: 1, name: 'Dairy'}, {id: 2, name: 'Bakery'}]
        const w = mount(CategorySelectChip, {props: {categories, row}, attachTo: document.body, global: {plugins, stubs: {...stubs, VMenu: {template: '<div class="menu"><slot /></div>'}}}})

        await w.findAll('.menu .v-list-item')[1]!.trigger('click')

        expect(w.emitted('update')).toEqual([[{id: 2, name: 'Bakery'}]])
        w.unmount()
    })
})
