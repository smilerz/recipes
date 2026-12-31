/**
 * LotSummary is how one inventory lot reads wherever it is not in table columns: the amount and food, then its code, location, expiry and
 * when it was opened.
 */
import {describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import LotSummary from '@/components/display/LotSummary.vue'
import ExpiryChip from '@/components/display/ExpiryChip.vue'
import {expiryDateLabel} from '@/utils/pantry_utils'

const lot = (over: Record<string, unknown> = {}) => ({
    id: 7, amount: 2, unit: {id: 1, name: 'bottle'}, food: {id: 1, name: 'Gin'}, code: 'ABC', subLocation: 'Top shelf',
    inventoryLocation: {id: 1, name: 'Bar', isFreezer: false}, expires: new Date(2030, 0, 1), openedAt: null, ...over,
}) as any

const mountLot = (over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => mount(LotSummary, {
    props: {item: lot(over), ...props},
    global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {Opened: 'Opened'}}, missingWarn: false, fallbackWarn: false})]},
})

describe('LotSummary', () => {
    it('shows the amount and food, the code, the location with its shelf, and the expiry', () => {
        const w = mountLot()
        expect(w.text()).toContain('2 bottle Gin')
        expect(w.text()).toContain('ABC')
        expect(w.text()).toContain('Bar · Top shelf')
        expect(w.findComponent(ExpiryChip).props('expires')).toEqual(new Date(2030, 0, 1))
    })

    it('leaves out what the lot does not have', () => {
        const w = mountLot({code: '', subLocation: '', expires: null, unit: null})
        expect(w.find('[data-test="lot-code"]').exists()).toBe(false)
        expect(w.find('[data-test="expiry-chip"]').exists()).toBe(false)
        expect(w.find('[data-test="opened-chip-7"]').exists()).toBe(false)
        expect(w.text()).toContain('2 Gin')
        expect(w.text()).not.toContain('·')
    })

    it('marks a freezer location', () => {
        const w = mountLot({inventoryLocation: {id: 2, name: 'Chest', isFreezer: true}})
        expect(w.find('[data-test="lot-location"] .fa-snowflake').exists()).toBe(true)
    })

    // freezing stops the clock: a date from before it went in the freezer says nothing, unless the food has a frozen shelf life
    it.each([[null, false], [90, true]])('shows the expiry of a frozen lot only when its food has a frozen shelf life (%s days)', (days, shown) => {
        const w = mountLot({inventoryLocation: {id: 2, name: 'Chest', isFreezer: true}, food: {id: 1, name: 'Peas', shelfLifeDaysFrozen: days}})
        expect(w.find('[data-test="expiry-chip"]').exists()).toBe(shown)
    })

    it('says when it was opened, and can take that back only where asked to', async () => {
        const openedAt = new Date(2026, 0, 5)
        expect(mountLot({openedAt}).find('[data-test="opened-chip-7"] .v-chip__close').exists()).toBe(false)
        const w = mountLot({openedAt}, {unopenable: true})
        await w.get('[data-test="opened-chip-7"] .v-chip__close').trigger('click')
        expect(w.emitted('unopen')).toHaveLength(1)
    })
})

describe('LotSummary dates', () => {
    it('writes the day the lot was opened', () => {
        const openedAt = new Date(Date.UTC(2026, 0, 5))

        const chip = mountLot({openedAt}).get('[data-test="opened-chip-7"]')

        expect(chip.text()).toBe(`Opened ${expiryDateLabel(openedAt)}`)
    })

    it('hands the expiry chip the day it is to be judged against', () => {
        const now = new Date(2029, 11, 30)

        expect(mountLot({}, {now}).findComponent(ExpiryChip).props('now')).toEqual(now)
    })
})
