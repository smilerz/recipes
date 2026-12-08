/**
 * PageHeader is what a page's head looks like, as a dialog's header is: Back, the icon, the title and subtitle, and the page's actions.
 * When the page also has a search, a toolbar or filter chips, they are in the same bar and it is pinned under the app bar: one bar that steps
 * aside while the page scrolls down and is back on the first scroll up. A page with only a title has a plain header that scrolls away.
 */
import {describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia} from 'pinia'
import {createI18n} from 'vue-i18n'

const back = vi.spyOn(window.history, 'go').mockImplementation(() => {})

import PageHeader from '@/components/common/PageHeader.vue'

function mountHeader(props: Record<string, any> = {}, slots: Record<string, string> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(PageHeader, {
        props: {title: 'Foods', icon: 'fa-solid fa-carrot', ...props},
        slots,
        global: {plugins: [createPinia(), i18n]},
    })
}

describe('PageHeader', () => {
    it('shows the icon, the title and the subtitle', () => {
        const w = mountHeader({subTitle: '2851 foods'})
        expect(w.get('[data-test="page-title"]').text()).toContain('Foods')
        expect(w.text()).toContain('2851 foods')
        expect(w.find('.fa-carrot').exists()).toBe(true)
    })

    it('has a Back button that goes back, unless the page has nothing to go back to', async () => {
        const w = mountHeader()
        await w.get('[data-test="page-back"]').trigger('click')
        expect(back).toHaveBeenCalledWith(-1)

        expect(mountHeader({showBack: false}).find('[data-test="page-back"]').exists()).toBe(false)
    })

    it('puts the actions of the page next to the title', () => {
        const w = mountHeader({}, {actions: '<button class="my-action">New</button>'})
        expect(w.get('.my-action').text()).toBe('New')
    })

    it('replaces the title row where a page has something else to show, such as a selection bar', () => {
        const w = mountHeader({}, {header: '<div class="my-selection">3 selected</div>'})
        expect(w.find('.my-selection').exists()).toBe(true)
        expect(w.text()).not.toContain('Foods')
    })

    it('is a plain header, not a bar, when it holds only a title', () => {
        const w = mountHeader()
        expect(w.find('.chrome-bar').exists()).toBe(false)
    })

    it.each(['search', 'toolbar', 'chips'])('pins the header and its %s as one bar', slot => {
        const w = mountHeader({}, {[slot]: `<div class="my-${slot}">x</div>`})
        const bar = w.get('.chrome-bar--top')
        expect(bar.text()).toContain('Foods')
        expect(bar.find(`.my-${slot}`).exists()).toBe(true)
        expect(bar.classes()).toContain('chrome-bar--on-background')
    })

    it('keeps what is under the title row when the page shows its title elsewhere', () => {
        const w = mountHeader({noHeader: true}, {toolbar: '<div class="my-toolbar">x</div>'})
        expect(w.find('.chrome-bar--top .my-toolbar').exists()).toBe(true)
        expect(w.text()).not.toContain('Foods')
        expect(w.find('[data-test="page-back"]').exists()).toBe(false)
    })

    it('has room under the title row, in the same card, for what belongs to it', () => {
        const w = mountHeader({}, {extra: '<div class="my-extra">widget</div>'})
        expect(w.get('.v-card .my-extra').text()).toBe('widget')
    })

    // a page whose content is several containers side by side has no one container to put the head in: the head brings its own, so the bar
    // spans the page and its content lines up with the rest
    it('can bring its own page-width container, so the bar spans the page and the content lines up with the rest', () => {
        const w = mountHeader({contained: true}, {toolbar: '<div class="my-toolbar">x</div>'})
        expect(w.find('.chrome-bar--top .v-container .my-toolbar').exists()).toBe(true)
        expect(mountHeader({}, {toolbar: '<div class="my-toolbar">x</div>'}).find('.v-container').exists()).toBe(false)
    })

    // a page whose content below carries its own title (an editor) has only Back and its actions in the head
    it('has Back and the actions but no title block when the page gives no title', () => {
        const w = mountHeader({title: undefined, icon: undefined}, {actions: '<button class="my-action">View</button>'})
        expect(w.find('[data-test="page-back"]').exists()).toBe(true)
        expect(w.find('.my-action').exists()).toBe(true)
        expect(w.find('[data-test="page-title"]').exists()).toBe(false)
    })
})
