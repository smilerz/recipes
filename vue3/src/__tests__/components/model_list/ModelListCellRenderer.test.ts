import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {Settings} from 'luxon'
import {TCookLog, TViewLog} from '@/types/Models'
import {buildSubtitleParts} from '@/utils/utils'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory, RouterLink} from 'vue-router'

import ModelListCellRenderer from '@/components/model_list/ModelListCellRenderer.vue'

function mountCell(header: any, item: Record<string, any>) {
    const i18n = createI18n({
        legacy: false,
        locale: 'en',
        messages: {en: {Recipes: 'Recipes', Children: 'Children'}},
    })
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            {path: '/', name: 'StartPage', component: {template: '<div />'}},
            {path: '/search', name: 'SearchPage', component: {template: '<div />'}},
        ],
    })
    return mount(ModelListCellRenderer, {
        props: {item, header, displayMode: 'text', showHeaders: true},
        global: {plugins: [i18n, router]},
    })
}

describe('ModelListCellRenderer — number column with filterLink', () => {
    const filterLinkHeader = {
        title: 'Recipes',
        key: 'numrecipe',
        type: 'number',
        align: 'end',
        emphasizeNonZero: true,
        filterLink: {route: 'SearchPage', param: 'foods'},
    }

    it('renders a router-link when value > 0 and filterLink is set', () => {
        const wrapper = mountCell(filterLinkHeader, {id: 42, numrecipe: 5})
        const link = wrapper.findComponent(RouterLink)
        expect(link.exists()).toBe(true)
        expect(link.props('to')).toEqual({name: 'SearchPage', query: {foods: 42, includeChildren: 'false'}})
        expect(wrapper.text()).toContain('5')
    })

    it('renders plain (non-link) text when value is 0 even with filterLink set', () => {
        // Zero stat → no link (no recipes to filter to)
        const wrapper = mountCell(filterLinkHeader, {id: 42, numrecipe: 0})
        expect(wrapper.findComponent(RouterLink).exists()).toBe(false)
        expect(wrapper.text()).toContain('0')
    })

    it('renders plain text when value > 0 but filterLink is NOT set', () => {
        const plainHeader = {
            title: 'Recipes',
            key: 'numrecipe',
            type: 'number',
            align: 'end',
        }
        const wrapper = mountCell(plainHeader, {id: 42, numrecipe: 5})
        expect(wrapper.findComponent(RouterLink).exists()).toBe(false)
        expect(wrapper.text()).toContain('5')
    })

    it('renders nothing visible when value is null', () => {
        const wrapper = mountCell(filterLinkHeader, {id: 42, numrecipe: null})
        expect(wrapper.findComponent(RouterLink).exists()).toBe(false)
        expect(wrapper.text().trim()).toBe('')
    })
})

describe('ModelListCellRenderer — the other column types', () => {
    const header = (extra: Record<string, any>) => ({title: 'Column', key: 'value', ...extra})

    it('says yes for a set flag in text mode, shows its icon in icon mode, and nothing for an unset one', async () => {
        const flag = header({type: 'boolean-indicator', trueIcon: 'fa-solid fa-check'})
        expect(mountCell(flag, {value: true}).text()).toBe('Yes')
        expect(mountCell(flag, {value: false}).text()).toBe('')

        const icon = mountCell(flag, {value: true})
        await icon.setProps({displayMode: 'icon'})
        expect(icon.find('.fa-check').exists()).toBe(true)
        expect(icon.text()).toBe('')
    })

    it.each(['status-chip', 'color-chip'])('shows a %s only when there is a value', (type) => {
        expect(mountCell(header({type}), {value: 'red'}).find('.v-chip').text()).toBe('red')
        expect(mountCell(header({type}), {value: ''}).find('.v-chip').exists()).toBe(false)
    })

    it('shows the chip mapped to the value, the default one for an unmapped value, and runs the click handler', async () => {
        const chipClickHandler = vi.fn()
        const chips = header({type: 'label-chip', chipClickHandler, chipMap: {a: {label: 'Children', color: 'info'}, _default: {label: 'Recipes', color: 'error'}}})

        const mapped = mountCell(chips, {value: 'a'})
        expect(mapped.find('.v-chip').text()).toBe('Children')
        expect(mountCell(chips, {value: 'zzz'}).find('.v-chip').text()).toBe('Recipes')

        await mapped.find('.v-chip').trigger('click')
        expect(chipClickHandler).toHaveBeenCalledWith({value: 'a'})
    })

    it('joins a list field by the named property, and follows a nested field', () => {
        expect(mountCell(header({joinField: 'name'}), {value: [{name: 'Salt'}, {name: 'Rum'}]}).text()).toBe('Salt, Rum')
        expect(mountCell(header({field: 'unit.name'}), {unit: {name: 'cup'}}).text()).toBe('cup')
    })
})

describe('ModelListCellRenderer — when a history or cook log entry was created', () => {
    const before = {locale: Settings.defaultLocale, zone: Settings.defaultZone}
    beforeEach(() => {
        Settings.defaultLocale = 'en-US'
        Settings.defaultZone = 'America/Chicago'
    })
    afterEach(() => {
        Settings.defaultLocale = before.locale
        Settings.defaultZone = before.zone
    })

    const createdAt = new Date('2026-12-25T15:15:30Z')
    const shown = '12/25/2026, 9:15 AM'
    // luxon separates the time from AM/PM with a narrow no-break space
    const plain = (s: string) => s.replace(/\s+/g, ' ').trim()

    it.each([['CookLog', TCookLog], ['ViewLog', TViewLog]])('%s shows a short local date and time, in the cell and the subtitle', (_name, model) => {
        const header = model.tableHeaders.find(h => h.key === 'createdAt')!
        expect(plain(mountCell(header, {id: 1, createdAt}).text())).toBe(shown)
        expect(buildSubtitleParts({id: 1, createdAt}, [header], k => k).map(p => plain(p.text))).toEqual([shown])
    })

    it('shows nothing for an entry without a date', () => {
        const header = TViewLog.tableHeaders.find(h => h.key === 'createdAt')!
        expect(mountCell(header, {id: 1, createdAt: undefined}).text()).toBe('')
        expect(buildSubtitleParts({id: 1}, [header], k => k)).toEqual([])
    })
})
