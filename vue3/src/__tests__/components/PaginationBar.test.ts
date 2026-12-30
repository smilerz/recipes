/**
 * PaginationBar is the one way a list pages: first, previous, the range of the items on the page and their total, next, last.
 * The range ("51-100 / 2851") says which items are on the page whatever the page size is, so there are no page numbers.
 */
import {describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {VSelect} from 'vuetify/components'
import PaginationBar from '@/components/common/PaginationBar.vue'

function mountBar(props: Record<string, any> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(PaginationBar, {
        props: {page: 2, itemsLength: 2851, itemsPerPage: 50, ...props},
        global: {plugins: [createPinia(), i18n]},
    })
}

const button = (w: ReturnType<typeof mountBar>, name: string) => w.get(`[data-test="page-${name}"]`)

describe('PaginationBar', () => {
    it('shows the range of the items on the page and their total', () => {
        expect(mountBar().text()).toContain('51-100 / 2851')
    })

    // pinned, it is a band across the screen like the page's head: a surface, with a line over it
    it('is a surface band with a top line when pinned', () => {
        const w = mountBar()
        expect(w.get('.chrome-bar').classes()).not.toContain('chrome-bar--on-background')
        expect(w.get('[data-test="pagination-bar"]').classes()).toEqual(expect.arrayContaining(['w-100', 'border-t']))

        const inPlace = mountBar({pinned: false}).get('[data-test="pagination-bar"]').classes()
        expect(inPlace).not.toContain('w-100')
        expect(inPlace).not.toContain('border-t')
    })

    it('ends the range at the total on the last page', () => {
        expect(mountBar({page: 58}).text()).toContain('2851-2851 / 2851')
    })

    it('shows nothing when there are no items', () => {
        expect(mountBar({itemsLength: 0}).find('[data-test="pagination-bar"]').exists()).toBe(false)
    })

    it.each([
        ['first', 1],
        ['prev', 1],
        ['next', 3],
        ['last', 58],
    ])('the %s button goes to page %i', async (name, target) => {
        const w = mountBar()
        await button(w, name).trigger('click')
        expect(w.emitted('update:page')![0]).toEqual([target])
    })

    // from the middle of the list, where each of the four leads somewhere different
    it.each([
        ['first', 1],
        ['prev', 4],
        ['next', 6],
        ['last', 58],
    ])('from page 5 the %s button goes to page %i', async (name, target) => {
        const w = mountBar({page: 5})
        await button(w, name).trigger('click')
        expect(w.emitted('update:page')).toEqual([[target]])
    })

    it.each([0, -1])('counts everything as one page with %i items per page', perPage => {
        const w = mountBar({page: 1, itemsPerPage: perPage})

        expect(button(w, 'next').attributes('disabled')).toBeDefined()
        expect(button(w, 'last').attributes('disabled')).toBeDefined()
    })

    // the list can shrink under the page being shown, or the page can come from the address
    it.each([
        ['prev', 99, 58],
        ['next', -3, 1],
    ])('keeps the %s button inside the pages there are (from page %i)', async (name, page, target) => {
        const w = mountBar({page})
        await button(w, name).trigger('click')
        expect(w.emitted('update:page')).toEqual([[target]])
    })

    it('has no way back from the first page, nor forward from the last', () => {
        const first = mountBar({page: 1})
        expect(button(first, 'first').attributes('disabled')).toBeDefined()
        expect(button(first, 'prev').attributes('disabled')).toBeDefined()
        expect(button(first, 'next').attributes('disabled')).toBeUndefined()

        const last = mountBar({page: 58})
        expect(button(last, 'next').attributes('disabled')).toBeDefined()
        expect(button(last, 'last').attributes('disabled')).toBeDefined()
        expect(button(last, 'prev').attributes('disabled')).toBeUndefined()
    })

    // a page with several tables cannot pin one bar per table (they would stack at the bottom): each pages in place, under its table
    it('can sit in place, without being pinned, for a page with several tables', () => {
        const w = mountBar({pinned: false})

        expect(w.find('.chrome-bar').exists()).toBe(false)
        expect(w.get('[data-test="page-range"]').text()).toBe('51-100 / 2851')
    })

    // a list with a settings panel has its page size there; a page without one gives the bar the size and the bar shows a small control
    it('has no page size control unless the page gives it the size', () => {
        expect(mountBar().find('[data-test="page-size"]').exists()).toBe(false)
        expect(mountBar({pageSize: 50}).find('[data-test="page-size"]').exists()).toBe(true)
    })

    it('shows the size as a small control at the end of the bar, and reports a new one', () => {
        const w = mountBar({pageSize: 50})
        const control = w.findComponent(VSelect)

        expect(control.props('modelValue')).toBe(50)
        expect(control.props('items')).toEqual([10, 25, 50, 100])

        control.vm.$emit('update:modelValue', 25)

        expect(w.emitted('update:pageSize')).toEqual([[25]])
    })
})
