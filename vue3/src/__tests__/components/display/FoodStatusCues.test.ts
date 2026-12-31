import {describe, it, expect} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'

import FoodStatusCues from '@/components/display/FoodStatusCues.vue'

// The marks beside a food in a shopping review: in the pantry (the jar), covered by a substitute on hand, and already on the shopping list.
// They are what lets the person untick what they have or what is already coming, without opening the food.
const messages = {
    en: {OnHand: 'On hand', OnShoppingList: 'On the shopping list', SubstituteOnHand: 'You have a substitute on hand.', SubstituteAvailable: 'Substitute: {names}'},
}

function mountCues(food: Record<string, unknown> | null) {
    const i18n = createI18n({legacy: false, locale: 'en', messages, missingWarn: false, fallbackWarn: false})
    return mount(FoodStatusCues, {props: {food: food as any}, global: {plugins: [i18n]}})
}

const jar = (w: ReturnType<typeof mountCues>) => w.find('[data-test="cue-pantry"]')
const cart = (w: ReturnType<typeof mountCues>) => w.find('[data-test="cue-listed"]')
const swap = (w: ReturnType<typeof mountCues>) => w.find('[data-test="cue-substitute"]')

describe('FoodStatusCues', () => {
    it('shows nothing for a food that is neither stocked nor listed', () => {
        const w = mountCues({inInventory: 'False', shopping: 'False', substituteOnhand: false})
        expect(jar(w).exists()).toBe(false)
        expect(cart(w).exists()).toBe(false)
        expect(swap(w).exists()).toBe(false)
    })

    it('shows the pantry jar for a stocked food, whatever way the server spelled the flag', () => {
        expect(jar(mountCues({inInventory: 'True', shopping: 'False'})).exists()).toBe(true)
        expect(jar(mountCues({inInventory: true, shopping: 'False'})).exists()).toBe(true)
    })

    it('shows the cart for a food that is already on the shopping list, labelled for screen readers', () => {
        const w = mountCues({inInventory: 'False', shopping: 'True'})
        expect(cart(w).exists()).toBe(true)
        expect(cart(w).attributes('aria-label')).toBe('On the shopping list')
    })

    it('shows both marks for a food that is stocked and listed', () => {
        const w = mountCues({inInventory: 'True', shopping: 'True'})
        expect(jar(w).exists()).toBe(true)
        expect(cart(w).exists()).toBe(true)
    })

    it('shows the swap mark and the first substitute for a food a substitute covers', () => {
        const w = mountCues({inInventory: 'False', shopping: 'False', substituteOnhand: true, availableSubstitutes: [{name: 'Honey'}]})
        expect(swap(w).exists()).toBe(true)
        expect(w.text()).toContain('Honey')
    })

    it('shows nothing when there is no food', () => {
        const w = mountCues(null)
        expect(jar(w).exists()).toBe(false)
        expect(cart(w).exists()).toBe(false)
    })

    it('shows only the jar for a stocked food that a substitute would also cover', () => {
        const w = mountCues({inInventory: 'True', shopping: 'False', substituteOnhand: true, availableSubstitutes: [{name: 'Honey'}]})
        expect(jar(w).exists()).toBe(true)
        expect(swap(w).exists()).toBe(false)
        expect(w.text()).not.toContain('Honey')
    })
})
