import {describe, it, expect, afterEach} from 'vitest'
import {mountPage} from '@/__tests__/pages/page-mount-helper'

import PantryFields from '@/components/display/PantryFields.vue'

const STUBS = {
    ModelSelect: {name: 'ModelSelect', props: ['modelValue', 'model'], emits: ['update:modelValue'], template: '<div class="stub-model-select"/>'},
}

describe('PantryFields — Food and Location on one line', () => {
    const originalWidth = window.innerWidth
    afterEach(() => {
        window.innerWidth = originalWidth
    })

    function mountFields(props: Record<string, any> = {}, width = 1400) {
        window.innerWidth = width
        // a Vuetify instance created at this width, so the phone/desktop switch follows it
        return mountPage(PantryFields, {props: {foodId: null, ...props}, global: {stubs: STUBS, plugins: []}})
    }
    const selects = (w: any) => w.findAllComponents({name: 'ModelSelect'})

    // nothing else on the line: the page's + adds (and quick-adds a filtered food), the pickers have no Add of their own
    it.each([1400, 600])('is the Food picker and then the Location picker, and no button (%i px wide)', (width) => {
        const w = mountFields({}, width)

        expect(selects(w).map((s: any) => s.props('model'))).toEqual(['Food', 'InventoryLocation'])
        expect(w.element.children).toHaveLength(2)
        expect(w.findAll('button, a, .v-btn')).toHaveLength(0)
    })

    it('shows the chosen food, and reports a new one', () => {
        const w = mountFields({foodId: 104})

        expect(selects(w)[0].props('modelValue')).toBe(104)
        selects(w)[0].vm.$emit('update:modelValue', 7)
        expect(w.emitted('update:foodId')).toEqual([[7]])
    })

    it('reports a cleared food as null', () => {
        const w = mountFields({foodId: 104})

        selects(w)[0].vm.$emit('update:modelValue', undefined)

        expect(w.emitted('update:foodId')).toEqual([[null]])
    })

    it('shows the chosen location, and reports a new one', () => {
        const location = {id: 3, name: 'Pantry'}
        const w = mountFields({inventoryLocation: location})

        expect(selects(w)[1].props('modelValue')).toEqual(location)
        selects(w)[1].vm.$emit('update:modelValue', {id: 4, name: 'Fridge'})
        expect(w.emitted('update:inventoryLocation')).toEqual([[{id: 4, name: 'Fridge'}]])
    })

    it('is a narrow bar on desktop and the full width on a phone', () => {
        expect((mountFields({}, 1400).element as HTMLElement).style.maxWidth).toBe('560px')
        expect((mountFields({}, 600).element as HTMLElement).style.maxWidth).toBe('')
    })

    it('picks a food by its id, clearable and searching from the start', () => {
        const food = selects(mountFields())[0]

        // the stub declares only model and value, so the rest arrives as attributes
        expect(food.attributes()).toMatchObject({object: 'false', mode: 'single', 'can-clear': 'true', 'search-on-load': 'true'})
    })
})
