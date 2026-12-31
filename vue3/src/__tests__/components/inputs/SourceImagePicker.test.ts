/**
 * Unit coverage for SourceImagePicker — the multi-select thumbnail grid shared
 * by the import wizard (Cover/#n ordering badges) and the recipe image editor
 * (plain check badges). Selection is an ordered v-model array of image URLs.
 */
import {describe, it, expect} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'

import SourceImagePicker from '@/components/inputs/SourceImagePicker.vue'

function mountPicker(props: any = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Cover: 'Cover', Image: 'Image'}}, missingWarn: false, fallbackWarn: false})
    return mount(SourceImagePicker, {
        props: {images: ['a.jpg', 'b.jpg', 'c.jpg'], modelValue: [], ...props},
        global: {plugins: [i18n]},
    })
}

describe('SourceImagePicker', () => {
    it('renders one selectable card per image', () => {
        const w = mountPicker()
        expect(w.findAll('.v-card').length).toBe(3)
    })

    it('clicking a selected image removes it from the selection', async () => {
        const w = mountPicker({modelValue: ['b.jpg']})
        await w.findAll('.v-card')[1].trigger('click')
        const emitted = w.emitted('update:modelValue')
        expect(emitted![0][0]).toEqual([])
    })

    it('appends new selections to the end, preserving order', async () => {
        const w = mountPicker({modelValue: ['c.jpg']})
        await w.findAll('.v-card')[0].trigger('click') // add a.jpg
        const emitted = w.emitted('update:modelValue')
        expect(emitted![0][0]).toEqual(['c.jpg', 'a.jpg'])
    })

    it('with showCoverBadge, first selected shows "Cover" and the next shows its position', () => {
        const w = mountPicker({modelValue: ['a.jpg', 'b.jpg'], showCoverBadge: true})
        const chips = w.findAll('.v-chip')
        expect(chips.length).toBe(2)
        expect(chips[0].text()).toContain('Cover')
        expect(chips[1].text()).toContain('2')
    })

    it('without showCoverBadge, selected images show a check icon, not a number or Cover', () => {
        const w = mountPicker({modelValue: ['a.jpg'], showCoverBadge: false})
        const chips = w.findAll('.v-chip')
        expect(chips.length).toBe(1)
        expect(chips[0].text()).not.toContain('Cover')
        expect(chips[0].find('.v-icon').exists()).toBe(true)
    })
})

describe('SourceImagePicker edge cases', () => {
    it('renders no card and no badge for an empty image list', () => {
        const w = mountPicker({images: [], modelValue: []})
        expect(w.findAll('.v-card')).toHaveLength(0)
        expect(w.findAll('.v-chip')).toHaveLength(0)
    })

    it('removes every copy of a URL selected twice, and keeps the others in order', async () => {
        const w = mountPicker({modelValue: ['b.jpg', 'c.jpg', 'b.jpg', 'a.jpg']})
        await w.findAll('.v-card')[1].trigger('click')
        expect(w.emitted('update:modelValue')).toEqual([[['c.jpg', 'a.jpg']]])
    })

    it('toggles the card that was clicked when the selection is held by the parent', async () => {
        const w = mountPicker({modelValue: [], 'onUpdate:modelValue': (value: string[]) => w.setProps({modelValue: value})})
        const card = () => w.findAll('.v-card')[2]
        await card().trigger('click')
        expect(card().find('.v-chip').exists()).toBe(true)
        await card().trigger('click')
        expect(card().find('.v-chip').exists()).toBe(false)
        expect(w.emitted('update:modelValue')).toEqual([[['c.jpg']], [[]]])
    })
})

describe('SourceImagePicker keyboard and assistive technology', () => {
    const held = (props: any = {}) => {
        const w: any = mountPicker({modelValue: [], 'onUpdate:modelValue': (value: string[]) => w.setProps({modelValue: value}), ...props})
        return w
    }
    const cards = (w: any) => w.findAll('.v-card')

    it('puts every card in the tab order as a toggle button that says whether it is selected', async () => {
        const w = held({modelValue: ['b.jpg']})
        expect(cards(w).map((c: any) => c.attributes('tabindex'))).toEqual(['0', '0', '0'])
        expect(cards(w).map((c: any) => c.attributes('role'))).toEqual(['button', 'button', 'button'])
        expect(cards(w).map((c: any) => c.attributes('aria-pressed'))).toEqual(['false', 'true', 'false'])
        await cards(w)[1].trigger('click')
        expect(cards(w)[1].attributes('aria-pressed')).toBe('false')
    })

    it.each(['Enter', ' '])('the %j key selects and unselects the card', async (key) => {
        const w = held()
        await cards(w)[2].trigger('keydown', {key})
        expect(cards(w)[2].attributes('aria-pressed')).toBe('true')
        await cards(w)[2].trigger('keydown', {key})
        expect(w.emitted('update:modelValue')).toEqual([[['c.jpg']], [[]]])
    })

    it('does not flip the card back and forth while Space is held down', async () => {
        const w = held()
        await cards(w)[0].trigger('keydown', {key: ' '})
        await cards(w)[0].trigger('keydown', {key: ' ', repeat: true})
        expect(w.emitted('update:modelValue')).toEqual([[['a.jpg']]])
    })

    it.each(['Enter', ' '])('keeps the %j key from doing anything else, such as scrolling the page', (key) => {
        const w = mountPicker()
        const event = new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true})
        cards(w)[0].element.dispatchEvent(event)
        expect(event.defaultPrevented).toBe(true)
    })

    it('names each card after its image, and after the badge that gives its place', () => {
        const w = mountPicker({modelValue: ['b.jpg', 'a.jpg'], showCoverBadge: true})
        expect(cards(w).map((c: any) => c.attributes('aria-label'))).toEqual(['Image 1, 2', 'Image 2, Cover', 'Image 3'])
    })

    it('leaves the name without a place where no badge gives one', () => {
        const w = mountPicker({modelValue: ['a.jpg']})
        expect(cards(w)[0].attributes('aria-label')).toBe('Image 1')
    })
})
