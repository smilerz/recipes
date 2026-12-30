/**
 * PageHeader is what a page's head looks like, as a dialog's header is: Back, the icon, the title and subtitle, and the page's actions.
 * With a search, a toolbar, filter chips or actions of its own, the head is a bar that counts: it is pinned under the app bar and steps aside
 * while the page scrolls down, together with every other bar. A head with only a title (and Back) does not count: it scrolls away with the page
 * unless something else on the screen does.
 */
import {describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {nextTick} from 'vue'
import {makePageScroller, removeScroller} from '../scrollContainer'
import {createPinia} from 'pinia'
import {createI18n} from 'vue-i18n'

const back = vi.spyOn(window.history, 'go').mockImplementation(() => {})

import PageHeader from '@/components/common/PageHeader.vue'
import {PAGE_SPAN_KEY} from '@/composables/usePageSpan'
import {currentPageName} from '@/utils/bottom_nav'
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'

function mountHeader(props: Record<string, any> = {}, slots: Record<string, string> = {}, pageSpan?: Record<string, number>) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(PageHeader, {
        props: {title: 'Foods', icon: 'fa-solid fa-carrot', ...props},
        slots,
        global: {plugins: [createPinia(), i18n], provide: pageSpan ? {[PAGE_SPAN_KEY as symbol]: pageSpan} : {}},
    })
}

describe('PageHeader', () => {
    // the content of the bar is in the page's own grid (container, row, column), so it lines up with the page's content at every width;
    // a page whose content is in narrower columns gives the head the same spans
    it('puts its content in the page\'s container and column, with the span the page provides', () => {
        const wide = mountHeader({}, {toolbar: '<div class="tb"/>'})
        const narrow = mountHeader({}, {toolbar: '<div class="tb"/>'}, {md: 8})
        const columnOf = (w: any, selector: string) => (w.get(selector).element as HTMLElement).closest('.v-col')!

        expect(columnOf(wide, '[data-test="page-title"]').classList.contains('v-col--cols-md-8')).toBe(false)
        expect(columnOf(narrow, '[data-test="page-title"]').classList.contains('v-col--cols-md-8')).toBe(true)
        expect(columnOf(narrow, '.tb').classList.contains('v-col--cols-md-8')).toBe(true)
        expect(narrow.get('[data-test="page-title"]').element.closest('.v-container')).not.toBeNull()
    })

    it('shows the icon, the title and the subtitle', () => {
        const w = mountHeader({subTitle: '2851 foods'})
        expect(w.get('[data-test="page-title"]').text()).toContain('Foods')
        expect(w.text()).toContain('2851 foods')
        expect(w.find('.fa-carrot').exists()).toBe(true)
        expect(w.get('[data-test="page-title"] .text-title-medium').text()).toBe('Foods')
        expect(w.get('[data-test="page-title"] .text-body-small').text()).toBe('2851 foods')
        expect(w.find('[data-test="page-title"] .fa-carrot').exists()).toBe(true)
    })

    // the pages with a button of their own in the phone's bottom bar are where you start from: there is nothing to go back to
    it.each([['StartPage', false], ['MealPlanPage', false], ['ShoppingListPage', false], ['DatabasePage', true], [undefined, true]])(
        'on %s shows Back: %s', (name, back) => {
            currentPageName.value = name as string | undefined
            try {
                expect(mountHeader().find('[data-test="page-back"]').exists()).toBe(back)
            } finally {
                currentPageName.value = undefined
            }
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
        // in the title's own row, after the title
        const title = w.get('[data-test="page-title"]').element
        const action = w.get('.my-action').element
        expect(action.parentElement).toBe(title.parentElement)
        expect(title.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('replaces the title row where a page has something else to show, such as a selection bar', () => {
        const w = mountHeader({}, {header: '<div class="my-selection">3 selected</div>'})
        expect(w.find('.my-selection').exists()).toBe(true)
        expect(w.text()).not.toContain('Foods')
    })

    const counts = (w: ReturnType<typeof mountHeader>) => w.findComponent(ScrollChromeBar).props('counts')

    it('does not count when it holds only a title and Back', () => {
        const w = mountHeader()
        expect(counts(w)).toBe(false)
        expect(w.get('.chrome-bar').classes()).toContain('chrome-bar--static')
    })

    // two bars pinned to the same edge would lie on top of each other: the head with nothing in it gives way, and scrolls off with the page
    it.each([['only a title', {}, false], ['actions', {actions: '<button>New</button>'}, true]])('with %s, and another bar at the top of the page, is a bar: %#',
        async (_name, slots, stays) => {
            makePageScroller()
            const other = mount(ScrollChromeBar, {props: {edge: 'top'}, slots: {default: '<button>Save all</button>'}, attachTo: document.body,
                global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})]}})
            const w = mountHeader({}, slots as Record<string, string>)
            await nextTick()
            expect(w.find('.chrome-bar').exists()).toBe(stays)
            expect(w.text()).toContain('Foods')

            other.unmount()
            await nextTick()
            expect(w.find('.chrome-bar').exists()).toBe(true)
            w.unmount()
            removeScroller()
        })

    it.each(['search', 'toolbar', 'chips', 'actions'])('counts when it has %s', slot => {
        expect(counts(mountHeader({}, {[slot]: '<div>x</div>'}))).toBe(true)
    })

    it('does not count actions it does not draw, because the page shows its title elsewhere', () => {
        expect(counts(mountHeader({noHeader: true}, {actions: '<button>New</button>'}))).toBe(false)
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

    // a page's description opens inside its head, as the old title card did: not in a second card that repeats the title
    it('opens the description under the same title row, and then scrolls with the page', () => {
        const slots = {description: '<p class="my-description">About foods</p>', actions: '<button class="my-action">New</button>', toolbar: '<div class="my-toolbar">x</div>'}
        const w = mountHeader({expanded: true}, slots)

        expect(w.find('.chrome-bar').exists()).toBe(false)
        expect(w.findAll('[data-test="page-title"]')).toHaveLength(1)
        // the row is the same one as when closed: the description is below it, not beside the title
        expect(w.get('[data-test="page-title"]').text()).not.toContain('About foods')
        expect(w.get('[data-test="page-description"]').text()).toBe('About foods')
        expect(w.findAll('[data-test="page-back"]')).toHaveLength(1)
        expect(w.findAll('.my-action')).toHaveLength(1)
        expect(w.find('.my-toolbar').exists()).toBe(true)
    })

    it('shows no description while closed, and pins', () => {
        const w = mountHeader({}, {description: '<p class="my-description">About foods</p>', toolbar: '<div class="my-toolbar">x</div>'})

        expect(w.find('.my-description').exists()).toBe(false)
        expect(w.find('.chrome-bar--top .my-toolbar').exists()).toBe(true)
    })

    // a page that replaces the title row (tabs, a selection bar) is still in the same band
    it('keeps what replaces the title row on the same band', () => {
        const w = mountHeader({}, {header: '<div class="my-tabs">tabs</div>'})
        expect(w.get('.v-card.border-b .my-tabs').text()).toBe('tabs')
        expect(w.findAll('.v-card')).toHaveLength(1)
        expect(w.find('[data-test="page-title"]').exists()).toBe(false)
        expect(w.find('[data-test="page-back"]').exists()).toBe(false)
    })

    // one head everywhere: a band across the screen; with Back at the left the title sits at the right, without Back it leads
    it('is a flat band, its title at the right only when Back is at the left', () => {
        const w = mountHeader()
        expect(w.get('.v-card').classes()).toEqual(expect.arrayContaining(['v-card--flat', 'border-b']))
        expect(w.get('[data-test="page-title"]').classes()).toContain('justify-end')

        expect(mountHeader({showBack: false}).get('[data-test="page-title"]').classes()).not.toContain('justify-end')
        const row = w.get('[data-test="page-title"]').element.parentElement!
        expect(row.firstElementChild!.getAttribute('data-test')).toBe('page-back')
        expect(w.findAll('.v-card')).toHaveLength(1)
    })

    it('has room under the title row, in the same card, for what belongs to it', () => {
        const w = mountHeader({}, {extra: '<div class="my-extra">widget</div>'})
        expect(w.get('.v-card .my-extra').text()).toBe('widget')
        const row = w.get('[data-test="page-title"]').element.parentElement!
        const extra = w.get('.my-extra').element
        expect(row.contains(extra)).toBe(false)
        expect(row.compareDocumentPosition(extra) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    // a page whose content below carries its own title (an editor) has only Back and its actions in the head
    it('has Back and the actions but no title block when the page gives no title', () => {
        const w = mountHeader({title: undefined, icon: undefined}, {actions: '<button class="my-action">View</button>'})
        expect(w.find('[data-test="page-back"]').exists()).toBe(true)
        expect(w.find('.my-action').exists()).toBe(true)
        expect(w.find('[data-test="page-title"]').exists()).toBe(false)
    })
})
