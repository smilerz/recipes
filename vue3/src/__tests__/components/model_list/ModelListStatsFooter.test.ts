import {describe, it, expect} from 'vitest'
import {mount} from '@vue/test-utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'
import ModelListStatsFooter from '@/components/model_list/ModelListStatsFooter.vue'
import type {StatDef} from '@/composables/modellist/types'

function mountFooter(statDefs: StatDef[], stats: Record<string, number>) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Showing: 'Showing'}}, missingWarn: false, fallbackWarn: false})
    return mount(ModelListStatsFooter, {
        props: {pageCount: 3, itemCount: 42, stats, statDefs},
        global: {plugins: [i18n]},
    })
}

describe('ModelListStatsFooter', () => {
    // The stats object is catalog-wide (not filtered), so its `total` must not be the
    // denominator of "Showing N / M": that chip describes the list on screen, which is
    // the filtered itemCount the table footer also reports.
    it('"Showing" uses the filtered itemCount, not the catalog-wide stats.total', () => {
        const w = mountFooter([], {total: 591})
        expect(w.text()).toContain('Showing 3 / 42')
        expect(w.text()).not.toContain('591')
    })

    it('renders stat chips with counts from the stats object', () => {
        const defs: StatDef[] = [
            {key: 'fooBar', labelKey: 'FooBar', icon: 'fa-solid fa-x', color: 'info'},
        ]
        const w = mountFooter(defs, {total: 10, fooBar: 7})
        expect(w.text()).toContain('FooBar: 7')
    })

    it('chips without a filter are not clickable and do not emit on click', async () => {
        const defs: StatDef[] = [
            {key: 'fooBar', labelKey: 'FooBar', icon: 'fa-solid fa-x', color: 'info'},
        ]
        const w = mountFooter(defs, {total: 10, fooBar: 7})
        // The "Showing X / Y" chip is first; skip it, target the stat chip
        const chips = w.findAll('.v-chip--label')
        expect(chips.length).toBe(1)
        await chips[0]!.trigger('click')
        expect(w.emitted('apply-filter')).toBeUndefined()
    })

    it('chips with a filter emit apply-filter with the resolved filter object', async () => {
        const defs: StatDef[] = [
            {
                key: 'neverCooked',
                labelKey: 'NeverCooked',
                icon: 'fa-regular fa-clock',
                color: 'warning',
                filter: () => ({timescookedLte: '0'}),
            },
        ]
        const w = mountFooter(defs, {total: 10, neverCooked: 3})
        // Find the clickable stat chip (the "Showing X / Y" chip has no label prop)
        const chip = w.find('.v-chip[role="button"]')
        expect(chip.exists()).toBe(true)
        await chip.trigger('click')
        const emitted = w.emitted('apply-filter')
        expect(emitted).toBeTruthy()
        expect(emitted![0]).toEqual([{timescookedLte: '0'}])
    })
})

describe('ModelListStatsFooter — nothing to count', () => {
    const defs: StatDef[] = [{key: 'fooBar', labelKey: 'FooBar', icon: 'fa-solid fa-x', color: 'info'}]

    it('shows zero for a count the stats do not hold', () => {
        expect(mountFooter(defs, {}).text()).toContain('FooBar: 0')
    })

    it('is not there at all for an empty page', async () => {
        const w = mountFooter(defs, {fooBar: 7})
        await w.setProps({pageCount: 0})
        expect(w.find('.v-card').exists()).toBe(false)
        await w.setProps({loading: true})
        expect(w.find('.v-card').exists()).toBe(true)
    })
})
