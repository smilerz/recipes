/**
 * #42 restoration: shopping_showFoodImages was a dead deviceSettings key (no UI toggle,
 * nothing ever rendered it) - the whole feature (Food.food_image FK, serializer exposure,
 * this thumbnail rendering) was dropped during a chain rebaseline. Restored end-to-end.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {flushPromises} from '@vue/test-utils'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia, type PiniaPlugin} from 'pinia'
import {createI18n} from 'vue-i18n'
import {ref} from 'vue'

vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_k: string, d: any) => ref(d)}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
vi.mock('vue-router', () => ({useRouter: () => ({push: vi.fn().mockResolvedValue(undefined)})}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class {}}))
vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vue-i18n')>()),
    useI18n: () => ({t: (key: string) => key}),
}))

import ShoppingLineItem from '@/components/display/ShoppingLineItem.vue'
import CropImage from '@/components/display/CropImage.vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {makeUserPreference} from '@/__tests__/factories'
import {useShoppingStore} from '@/stores/ShoppingStore'

function mountItem(showFoodImages: boolean, foodImage: any, checked = false, entry: Record<string, any> = {}, moreEntries: [number, any][] = []) {
    const prePopulate: PiniaPlugin = ({store}) => {
        if (store.$id === 'user_preference_store') {
            store.userSettings = makeUserPreference() as any
            store.activeSpace = {id: 1} as any
            store.deviceSettings.shopping_showFoodImages = showFoodImages
        }
    }
    const pinia = createPinia()
    pinia.use(prePopulate)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const shoppingListFood = {
        food: {id: 1, name: 'Milk', foodImage},
        entries: new Map([[1, {id: 1, amount: 1, checked, food: {id: 1, name: 'Milk'}, ...entry}], ...moreEntries]),
    }

    return mount(ShoppingLineItem, {
        props: {shoppingListFood} as any,
        global: {
            plugins: [pinia, i18n],
            stubs: {
                ShoppingLineItemDialog: {template: '<div/>'},
                PantryJarIndicator: {template: '<div/>'},
                ShoppingListsBar: {template: '<div/>'},
            },
        },
    })
}

describe('ShoppingLineItem food image (#42)', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
    })

    it('renders the food thumbnail when the setting is on and food has an image', () => {
        const w = mountItem(true, {preview: 'http://example.com/img.jpg', cropData: null})
        expect(w.find('.shopping-food-image').exists()).toBe(true)
        // the empty slot has the same class: it must be the picture itself, with the food's image
        expect(w.find('.shopping-food-image-empty').exists()).toBe(false)
        expect(w.findComponent(CropImage).props('src')).toBe('http://example.com/img.jpg')
        w.unmount()
    })

    it('does not render a thumbnail when the setting is off', () => {
        const w = mountItem(false, {preview: 'http://example.com/img.jpg', cropData: null})
        expect(w.find('.shopping-food-image').exists()).toBe(false)
        w.unmount()
    })

    it('renders an empty placeholder slot (alignment) when the setting is on but the food has no image', () => {
        const w = mountItem(true, null)
        expect(w.find('.shopping-food-image-empty').exists()).toBe(true)
        expect(w.findComponent(CropImage).exists()).toBe(false)
        w.unmount()
    })
})

// The one-tap "Add to pantry" on a marked-off line is a pantry add like Stock up: it goes into the shopping undo
// history as a note (greyed out there, since undo never removes inventory).
describe('ShoppingLineItem done and undo button', () => {
    // a bought line's button takes it back: it wears the icon of the Undo in the bar, not the plus of "add"
    it('shows the undo icon on a bought line', () => {
        const wrapper = mountItem(false, null, true)
        expect(wrapper.html()).toContain('fa-reply')
        const button = wrapper.findAllComponents({name: 'VBtn'})
        expect(button).toHaveLength(1)
        expect(button[0].props('icon')).toBe('fa-solid fa-reply')
        expect(button[0].props('color')).toBe('primary')
        expect(button[0].attributes('aria-label')).toBe('Undo')
        expect(wrapper.find('.fa-check').exists()).toBe(false)
        wrapper.unmount()
    })
})

describe('ShoppingLineItem for the left hand', () => {
    const side = (w: ReturnType<typeof mountItem>) => (w.find('.v-list-item__append [aria-label="Done"]').exists() ? 'right' : w.find('.v-list-item__prepend [aria-label="Done"]').exists() ? 'left' : 'nowhere')

    it('has the checkmark on the right, and on the left for a left-handed user', () => {
        const wrapper = mountItem(false, null, false)
        expect(side(wrapper)).toBe('right')
        wrapper.unmount()

        const left = mountItem(false, null, false)
        useUserPreferenceStore().userSettings.leftHanded = true
        return left.vm.$nextTick().then(() => {
            expect(side(left)).toBe('left')
            left.unmount()
        })
    })

    // (the setting is changed from the shopping page's own drawer, with the list in view: it must not need a reload)
    it('moves the checkmark when the setting is switched while the list is shown', async () => {
        const wrapper = mountItem(false, null, false)
        expect(side(wrapper)).toBe('right')

        useUserPreferenceStore().userSettings.leftHanded = true
        await wrapper.vm.$nextTick()
        expect(side(wrapper)).toBe('left')

        useUserPreferenceStore().userSettings.leftHanded = false
        await wrapper.vm.$nextTick()
        expect(side(wrapper)).toBe('right')
        wrapper.unmount()
    })
})

describe('ShoppingLineItem done button', () => {
    it('has a green checkmark on an open line', () => {
        const wrapper = mountItem(false, null, false)

        expect(wrapper.findAllComponents({name: 'VBtn'}).find(b => b.props('icon') === 'fa-solid fa-check')!.props('color')).toBe('success')
        expect(wrapper.find('[aria-label="Done"]').exists()).toBe(true)
        expect(wrapper.find('[aria-label="Undo"]').exists()).toBe(false)
        wrapper.unmount()
    })

    // (a plain button is drawn faded, so its green reads as grey)
    it('draws the checkmark in full colour, not faded', () => {
        const wrapper = mountItem(false, null, false)

        expect(wrapper.findAllComponents({name: 'VBtn'}).find(b => b.props('icon') === 'fa-solid fa-check')!.props('variant')).not.toBe('plain')
        expect(wrapper.findAllComponents({name: 'VBtn'}).find(b => b.props('icon') === 'fa-solid fa-check')!.props('variant')).toBe('text')
        wrapper.unmount()
    })
})

describe('ShoppingLineItem status icons', () => {
    // one checkmark: the button, which is the Done on an open line and the Undo on a bought one, on the side of the hand (leftHanded)
    it('has no checkmark of its own in the amount column on a bought line: the undo button is the one in that place', () => {
        const wrapper = mountItem(false, null, true)

        expect(wrapper.find('.shopping-qty-col .fa-check').exists()).toBe(false)
        expect(wrapper.findAll('.fa-reply').length).toBe(1)
        wrapper.unmount()
    })

    it('has the later icon of a postponed line at the end of the amount column, next to the food name', () => {
        const wrapper = mountItem(false, null, false, {delayUntil: new Date(Date.now() + 86400000)})
        const row = wrapper.get('.shopping-qty-col .shopping-amount-row')
        const amount = row.get('b').element
        const later = row.get('.fa-clock-rotate-left').element

        expect(amount.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(row.classes()).toContain('d-flex')
        wrapper.unmount()
    })
})

// a bought line does not offer the pantry: the jar next to the name says what is on hand, and Stock up (in the page's menu) is how things get there
describe('ShoppingLineItem on a bought line', () => {
    it('has no Add to Pantry button and no In pantry label, whether or not the food is on hand', async () => {
        const notOnHand = mountItem(false, null, true)
        expect(notOnHand.find('[data-test="add-pantry-chip"]').exists()).toBe(false)
        expect(notOnHand.text()).not.toContain('AddToPantry')
        notOnHand.unmount()

        const onHand = mountItem(false, null, true)
        ;(onHand.vm.$props.shoppingListFood.food as any).inInventory = true
        expect(onHand.text()).not.toContain('InPantry')
        // drawn again with the food on hand: the only button is still the one that takes the line back
        await onHand.vm.$forceUpdate()
        await onHand.vm.$nextTick()
        expect(onHand.text()).not.toContain('InPantry')
        expect(onHand.text()).not.toContain('AddToPantry')
        expect(onHand.findAllComponents({name: 'VBtn'}).map(b => b.props('icon'))).toEqual(['fa-solid fa-reply'])
        onHand.unmount()
    })
})

describe('ShoppingLineItem button press', () => {
    it.each([
        ['checks an open line off', false, true],
        ['takes a bought line back', true, false],
    ])('%s, for every entry and with undo', async (_case, checked, sent) => {
        const second = {id: 2, amount: 3, checked, food: {id: 1, name: 'Milk'}}
        const wrapper = mountItem(false, null, checked as boolean, undefined, [[2, second]])
        const spy = vi.spyOn(useShoppingStore(), 'setEntriesCheckedState').mockImplementation(() => {})

        await wrapper.get('.v-btn').trigger('click')

        expect(spy).toHaveBeenCalledWith([expect.objectContaining({id: 1, checked}), expect.objectContaining({id: 2, checked})], sent, true)
        wrapper.unmount()
    })
})

// what is left to buy is read off the amount column: one row for each unit, apart for bought and postponed
describe('ShoppingLineItem amounts', () => {
    const gram = {id: 1, name: 'g'}
    const litre = {id: 2, name: 'l'}
    const later = new Date(Date.now() + 86400000)
    const more = (entries: Record<string, any>[]): [number, any][] =>
        entries.map((e, i) => [i + 2, {id: i + 2, checked: false, food: {id: 1, name: 'Milk'}, ...e}])
    const rows = (first: Record<string, any>, ...others: Record<string, any>[]) => {
        const wrapper = mountItem(false, null, false, first, more(others))
        const out = wrapper.findAll('.shopping-amount-row').map(r => ({
            text: r.get('b').text().replace(/\s+/g, ' '),
            muted: r.get('b > span').classes().includes('text-disabled'),
            later: r.find('.fa-clock-rotate-left').exists(),
        }))
        wrapper.unmount()
        return out
    }
    const row = (text: string, muted = false, later = false) => ({text, muted, later})

    it('adds up the amounts of the same unit, and keeps other units and none apart', () => {
        expect(rows({amount: 100, unit: gram}, {amount: 50, unit: gram}, {amount: 2, unit: litre}, {amount: 3, unit: null}, {amount: 4}))
            .toEqual([row('150 g'), row('2 l'), row('7')])
    })

    it('keeps the bought part of a unit apart from what is still open', () => {
        expect(rows({amount: 100, unit: gram}, {amount: 30, unit: gram, checked: true}, {amount: 20, unit: gram, checked: true}))
            .toEqual([row('100 g'), row('50 g', true)])
    })

    it('keeps the postponed part apart, and marks it', () => {
        expect(rows({amount: 100, unit: gram}, {amount: 30, unit: gram, delayUntil: later}, {amount: 5, unit: gram, delayUntil: new Date(2000, 0, 1)}))
            .toEqual([row('105 g'), row('30 g', true, true)])
    })

    it('leaves out entries without an amount', () => {
        expect(rows({amount: 0, unit: gram}, {amount: 2, unit: litre})).toEqual([row('2 l')])
    })

    it('counts a line as bought only when every entry is', async () => {
        const wrapper = mountItem(false, null, true, {}, more([{amount: 1, checked: false}]))
        const spy = vi.spyOn(useShoppingStore(), 'setEntriesCheckedState').mockImplementation(() => {})

        expect(wrapper.find('[aria-label="Done"]').exists()).toBe(true)
        expect(wrapper.find('[aria-label="Undo"]').exists()).toBe(false)
        await wrapper.get('.v-btn').trigger('click')

        expect(spy.mock.calls.map(c => [c[1], c[2]])).toEqual([[true, true]])
        spy.mockRestore()
        wrapper.unmount()
    })
})
