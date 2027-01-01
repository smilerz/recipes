/**
 * The Category chip of the select bar. On a phone its choices sit in the Actions menu among plain rows (Postpone, Double, ...). As an outlined
 * chip it did not line up with those rows, so with `row` it is drawn as a menu row: icon, label, caret.
 */
import {describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import CategorySelectChip from '@/components/inputs/CategorySelectChip.vue'

const plugins = [createI18n({legacy: false, locale: 'en', messages: {en: {Category: 'Category'}}, missingWarn: false, fallbackWarn: false})]
const stubs = {ModelEditDialog: {template: '<div/>'}}

describe('CategorySelectChip', () => {
    it('is a chip by default', () => {
        const w = mount(CategorySelectChip, {props: {categories: []}, global: {plugins, stubs}})

        expect(w.find('.v-chip').exists()).toBe(true)
    })

    it('is a list row with its label as a menu row, not a chip', () => {
        const w = mount(CategorySelectChip, {props: {categories: [], row: true}, global: {plugins, stubs}})

        expect(w.find('.v-chip').exists()).toBe(false)
        expect(w.find('.v-list-item').exists()).toBe(true)
        expect(w.text()).toContain('Category')
    })

    it.each([false, true])('reports the category that was chosen (row: %s)', async (row) => {
        const categories = [{id: 1, name: 'Dairy'}, {id: 2, name: 'Bakery'}]
        const w = mount(CategorySelectChip, {props: {categories, row}, attachTo: document.body, global: {plugins, stubs: {...stubs, VMenu: {template: '<div class="menu"><slot /></div>'}}}})

        await w.findAll('.menu .v-list-item')[1]!.trigger('click')

        expect(w.emitted('update')).toEqual([[{id: 2, name: 'Bakery'}]])
        w.unmount()
    })
})
