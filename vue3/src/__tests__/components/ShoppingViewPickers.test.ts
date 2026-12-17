/**
 * The two controls that decide which list you are looking at, always visible above the list's search: the supermarket (it orders the
 * categories as the shop is walked) and the shopping lists (one or several) to show.
 */
import {describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import ShoppingViewPickers from '@/components/display/ShoppingViewPickers.vue'

function mountPickers(props: Record<string, any> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(ShoppingViewPickers, {
        props: {supermarket: null, lists: [], ...props},
        global: {plugins: [i18n], stubs: {ModelSelect: {name: 'ModelSelect', props: ['model', 'modelValue', 'mode', 'object'], template: '<div class="stub-model-select"/>'}}},
    })
}

describe('ShoppingViewPickers', () => {
    it('has a supermarket picker and a shopping list picker for several lists', () => {
        const w = mountPickers({supermarket: 3, lists: [5, 6]})
        const selects = w.findAllComponents({name: 'ModelSelect'})

        expect(selects.map(s => s.props('model'))).toEqual(['Supermarket', 'ShoppingList'])
        expect(selects[0].props('modelValue')).toBe(3)
        expect(selects[1].props('mode')).toBe('tags')
        expect(selects[1].props('modelValue')).toEqual([5, 6])
        expect(selects.every(s => s.props('object') === false)).toBe(true)
    })

    it('reports the supermarket and the lists that were chosen', () => {
        const w = mountPickers()
        const [supermarket, lists] = w.findAllComponents({name: 'ModelSelect'})

        supermarket.vm.$emit('update:modelValue', 4)
        lists.vm.$emit('update:modelValue', [1, 2])
        supermarket.vm.$emit('update:modelValue', null)

        expect(w.emitted('update:supermarket')).toEqual([[4], [null]])
        expect(w.emitted('update:lists')).toEqual([[[1, 2]]])
    })
})
