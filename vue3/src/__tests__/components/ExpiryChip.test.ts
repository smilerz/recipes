/**
 * ExpiryChip is how an expiry date is shown everywhere (the pantry table, the booking page and its confirm step): the date, without a time zone
 * shift, in one of three states: red once it has expired, amber when it is soon, neutral when it is fine.
 */
import {describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import {VChip} from 'vuetify/components'
import ExpiryChip from '@/components/display/ExpiryChip.vue'
import {expiryDateLabel} from '@/utils/pantry_utils'
import {Settings} from 'luxon'

// the expected dates are written the American way, whatever the machine's language
Settings.defaultLocale = 'en-US'

// an expiry is a date without a time, delivered as UTC midnight
const date = (iso: string) => new Date(iso)
const NOW = new Date('2026-07-10T12:00:00Z')

function mountChip(props: Record<string, any>, attrs: Record<string, any> = {}) {
    return mount(ExpiryChip, {props: {now: NOW, ...props}, attrs})
}

describe('ExpiryChip', () => {
    it('shows nothing without a date', () => {
        expect(mountChip({expires: null}).find('.v-chip').exists()).toBe(false)
        expect(mountChip({expires: undefined}).find('.v-chip').exists()).toBe(false)
    })

    it('shows the date as the pantry shows it, without a time zone shift', () => {
        const expires = date('2026-07-16')
        expect(mountChip({expires}).text()).toBe(expiryDateLabel(expires))
        // the day itself, not only what the shared formatter returns
        expect(mountChip({expires}).text()).toBe('Jul 16, 2026')
    })

    it.each([
        ['has expired', '2026-07-09', 'error'],
        ['expires today', '2026-07-10', 'warning'],
        ['is soon', '2026-07-13', 'warning'],
        ['is fine', '2026-09-01', ''],
    ])('is %s: %s is %s', (_label, iso, color) => {
        expect(mountChip({expires: date(iso)}).getComponent(VChip).props('color') ?? '').toBe(color)
    })

    it('is small unless it is told otherwise, and takes the classes it is given', () => {
        const small = mountChip({expires: date('2026-09-01')}, {class: 'me-2'})
        expect(small.getComponent(VChip).props('size')).toBe('small')
        expect(small.classes()).toContain('me-2')
        expect(mountChip({expires: date('2026-09-01'), size: 'default'}).getComponent(VChip).props('size')).toBe('default')
    })
})
