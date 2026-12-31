import {describe, it, expect, afterEach, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'

import ListToolbar from '@/components/model_list/ListToolbar.vue'
import {setTestDisplay} from '@/__tests__/testDisplay'

function mountToolbar(props: Record<string, any> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(ListToolbar, {
        props: {hasMultiSelect: true, ...props},
        global: {plugins: [i18n]},
    })
}

describe('ListToolbar — disableSearch hides only the search field', () => {
    it('renders the search input by default', () => {
        const w = mountToolbar()
        expect(w.find('input').exists()).toBe(true)
    })

    it('hides the search input when disableSearch is true', () => {
        const w = mountToolbar({disableSearch: true})
        expect(w.find('input').exists()).toBe(false)
    })

    it('keeps the multi-select toggle when search is disabled', () => {
        const w = mountToolbar({disableSearch: true, hasMultiSelect: true})
        expect(w.find('[aria-label="Select"]').exists()).toBe(true)
    })
})

describe('ListToolbar — hasSettings hides only the settings button', () => {
    it('shows the settings button alongside the filters by default', () => {
        const w = mountToolbar({hasFilters: true})
        expect(w.find('[aria-label="Settings"]').exists()).toBe(true)
    })

    it('hides the settings button, keeping filters, when hasSettings is false', () => {
        const w = mountToolbar({hasFilters: true, hasSettings: false})
        expect(w.find('[aria-label="Settings"]').exists()).toBe(false)
        expect(w.find('[aria-label="Filters"]').exists()).toBe(true)
    })
})


describe('ListToolbar — search slot', () => {
    it('shows whatever the page puts in the search slot instead of the search field', () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const w = mount(ListToolbar, {
            props: {hasFilters: true, hasMultiSelect: true},
            slots: {search: '<div class="custom-field">Food</div>'},
            global: {plugins: [i18n]},
        })

        expect(w.find('.custom-field').exists()).toBe(true)
        expect(w.find('input').exists()).toBe(false)
    })

    it('keeps the filter and select buttons beside it', () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const w = mount(ListToolbar, {
            props: {hasFilters: true, hasMultiSelect: true},
            slots: {search: '<div class="custom-field">Food</div>'},
            global: {plugins: [i18n]},
        })

        expect(w.find('[aria-label="Filters"]').exists()).toBe(true)
        expect(w.find('[aria-label="Select"]').exists()).toBe(true)
    })
})

describe('ListToolbar — phone layout with a search slot (regression coverage, written after the change)', () => {
    // a huge mobile breakpoint makes every width count as a phone
    function mountOnPhone(slots: Record<string, string>) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        setTestDisplay({mobileBreakpoint: 99999})
        return mount(ListToolbar, {
            props: {hasFilters: true, hasMultiSelect: true},
            slots,
            global: {plugins: [i18n]},
        })
    }

    it('keeps Filters, Select and the slotted field on one inline row on a phone', () => {
        const w = mountOnPhone({search: '<div class="custom-field">Food</div>'})

        expect(w.find('.model-list-toolbar-desktop .custom-field').exists()).toBe(true)
        expect(w.find('.model-list-toolbar-desktop [aria-label="Filters"]').exists()).toBe(true)
    })

    it('still uses the stacked phone layout when no field is slotted in', () => {
        const w = mountOnPhone({})

        expect(w.find('.model-list-toolbar-desktop').exists()).toBe(false)
    })
})

describe('ListToolbar — phone order', () => {
    afterEach(() => setTestDisplay({}))

    it('has the Filters and Select row above the search field', () => {
        setTestDisplay({mobileBreakpoint: 99999})
        const w = mountToolbar({hasFilters: true})

        const row = w.get('[role="toolbar"]').element
        const search = w.get('input').element

        expect(row.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
})

describe('ListToolbar search box', () => {
    afterEach(() => vi.useRealTimers())

    it('sends what was typed once typing stops', async () => {
        vi.useFakeTimers()
        const w = mountToolbar({query: ''})
        await w.get('input').setValue('soup')
        expect(w.emitted('update:query')).toBeUndefined()
        await vi.advanceTimersByTimeAsync(300)
        expect(w.emitted('update:query')).toEqual([['soup']])
        w.unmount()
    })

    // a reset that lands while the timer is still running must win, or the search it cleared comes back
    it('does not bring back typed text after the search was reset', async () => {
        vi.useFakeTimers()
        const w = mountToolbar({query: 'old'})
        await w.get('input').setValue('older')
        await w.setProps({query: ''})
        await vi.advanceTimersByTimeAsync(300)
        expect(w.emitted('update:query')).toBeUndefined()
        expect((w.get('input').element as HTMLInputElement).value).toBe('')
        w.unmount()
    })
})

// UX review Critical #5: the phone toolbar's buttons rendered at 24px, under the 44x44 touch target of WCAG 2.5.5. jsdom lays nothing
// out, so what stands for the size is the Vuetify class of it: large on a phone and never compact, small on the desktop.
describe('ListToolbar touch targets', () => {
    afterEach(() => setTestDisplay({}))

    const sortOptions = [{key: 'name', labelKey: 'Name'}]

    it('has large, uncompacted Filters, Select, sort and Settings buttons on a phone', () => {
        setTestDisplay({mobileBreakpoint: 99999})
        const w = mountToolbar({hasFilters: true, sortOptions})
        const buttons = w.findAll('.model-list-toolbar-carousel .v-btn')

        expect(buttons.map(b => b.text().replace(/\d+$/, ''))).toEqual(['Filters', 'Select', 'Name', 'Settings'])
        for (const button of buttons) {
            expect(button.classes()).toContain('v-btn--size-large')
            expect(button.classes()).not.toContain('v-btn--density-compact')
        }
        w.unmount()
    })

    it('keeps the Filters, Select and Settings buttons small on the desktop', () => {
        setTestDisplay({mobileBreakpoint: 0})
        const w = mountToolbar({hasFilters: true, sortOptions})

        expect(w.find('.model-list-toolbar-carousel').exists()).toBe(false)
        for (const label of ['Filters', 'Select', 'Settings']) {
            expect(w.get(`[aria-label="${label}"]`).classes()).toContain('v-btn--size-small')
        }
        w.unmount()
    })
})

describe('ListToolbar buttons report to the page', () => {
    afterEach(() => setTestDisplay({}))

    const sortOptions = [
        {key: 'name', labelKey: 'Name'},
        {key: 'rating', labelKey: 'Rating', defaultDescending: true},
        {key: 'created', labelKey: 'Created'},
        {key: 'score', labelKey: 'Score'},
    ]

    for (const [layout, mobileBreakpoint] of [['desktop', 0], ['phone', 99999]] as const) {
        it(`emits one event per button on the ${layout} layout`, async () => {
            setTestDisplay({mobileBreakpoint})
            const w = mountToolbar({hasFilters: true})
            const button = (label: string) => w.findAll('button').find(b => b.attributes('aria-label') === label || b.text().replace(/\d+$/, '') === label)!

            await button('Filters').trigger('click')
            await button('Select').trigger('click')
            await button('Settings').trigger('click')

            expect(w.emitted('open-filters')).toHaveLength(1)
            expect(w.emitted('toggle-select')).toHaveLength(1)
            expect(w.emitted('open-settings')).toHaveLength(1)
            w.unmount()
        })

        it(`turns a picked sort field into an ordering on the ${layout} layout`, async () => {
            setTestDisplay({mobileBreakpoint})
            const w = mountToolbar({sortOptions, ordering: 'name'})
            const menu = w.findComponent({name: 'SortMenuButton'})
            const pick = async (ordering: string, key: string) => {
                await w.setProps({ordering})
                menu.vm.$emit('select', key)
                return w.emitted('update:ordering')!.at(-1)![0]
            }

            expect(await pick('name', 'name')).toBe('-name')
            expect(await pick('-name', 'name')).toBe('name')
            expect(await pick('name', 'rating')).toBe('-rating')
            expect(await pick('name', 'created')).toBe('created')
            w.unmount()
        })
    }

    it('shows score as the sort while searching without an explicit ordering, name otherwise', async () => {
        setTestDisplay({mobileBreakpoint: 0})
        const w = mountToolbar({sortOptions, query: 'soup'})
        const menu = w.findComponent({name: 'SortMenuButton'})

        expect(menu.props('field')).toBe('score')
        await w.setProps({query: ''})
        expect(menu.props('field')).toBe('name')
        expect(menu.props('descending')).toBe(false)
        await w.setProps({ordering: '-rating'})
        expect(menu.props('field')).toBe('rating')
        expect(menu.props('descending')).toBe(true)
        w.unmount()
    })

    it('badges the filter button with the number of active filters', () => {
        setTestDisplay({mobileBreakpoint: 0})
        const w = mountToolbar({hasFilters: true, activeFilterCount: 4})
        expect(w.get('[aria-label="Filters"] .v-badge__badge').text()).toBe('4')
        w.unmount()
    })
})
