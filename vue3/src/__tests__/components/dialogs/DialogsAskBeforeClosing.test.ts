/**
 * Regression coverage (written before the hand-wired dirty of these dialogs was removed, so it passes on both sides of that change).
 * A dialog that holds input asks before it is closed over it, and one nobody touched closes freely: LogCooking, UserSpaceCreateUser,
 * ModelMerge, PantryBatch and BatchAddToMealPlan. Closing is the header X; the question is the shell's ActionConfirmDialog.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises} from '@vue/test-utils'
import {VNumberInput, VRating, VSelect} from 'vuetify/components'
import {mountPage} from '@/__tests__/pages/page-mount-helper'
import {makeFood} from '@/__tests__/factories'
import {useDialogEdits} from '@/composables/useDialogEdits'

import LogCookingDialog from '@/components/dialogs/LogCookingDialog.vue'
import UserSpaceCreateUserDialog from '@/components/dialogs/UserSpaceCreateUserDialog.vue'
import ModelMergeDialog from '@/components/dialogs/ModelMergeDialog.vue'
import PantryBatchDialog from '@/components/dialogs/PantryBatchDialog.vue'
import BatchAddToMealPlanDialog from '@/components/dialogs/BatchAddToMealPlanDialog.vue'

afterEach(() => { vi.restoreAllMocks(); opened.mockClear() })

// the real pickers tell the dialog around them about a pick (tested with them); these do the same with a button
const reporter = (name: string, value: unknown) => defineComponent({
    name, props: ['modelValue'], emits: ['update:modelValue'],
    setup(_, {emit}) {
        const {markEdited} = useDialogEdits()
        return () => h('button', {class: 'stub-pick', onClick: () => { markEdited(); emit('update:modelValue', value) }})
    },
})
// the question is answered No: what is under test is whether the dialog asks, not what is done with the answer
const opened = vi.fn(() => Promise.resolve(false))
const STUBS = {
    ActionConfirmDialog: {template: '<div class="stub-asked"/>', methods: {open: (...args: unknown[]) => (opened as any)(...args)}},
    VDialog: {inheritAttrs: false, template: '<div><slot/></div>'},
    ModelSelect: reporter('ModelSelect', {id: 5, name: 'Pick'}),
    VDateInput: reporter('VDateInput', '2026-12-24'),
}

type Mounted = ReturnType<typeof mountPage>
const close = async (w: Mounted) => {
    await flushPromises() // the question is rendered once the dialog holds input
    await w.get('.chrome-bar--top button').trigger('click')
    await flushPromises()
}
// the shell asks by calling open() on its confirm dialog, which exists only while the dialog holds input
const asked = (_w: Mounted) => opened.mock.calls.length > 0
/** what the dialog told its owner about being open; undefined while it has not tried to close */
const closed = (w: Mounted) => w.emitted('update:modelValue')
/** on a dialog that holds input: No leaves it open, Yes on the next try closes it */
async function answersNoThenYes(w: Mounted) {
    await close(w)
    expect(closed(w)).toBeUndefined()
    opened.mockResolvedValueOnce(true)
    await close(w)
    expect(opened).toHaveBeenCalledTimes(2)
    expect(closed(w)).toEqual([[false]])
}

describe('LogCookingDialog', () => {
    const mountIt = () => mountPage(LogCookingDialog, {props: {recipe: {id: 7, name: 'Soup', servings: 4} as any, modelValue: true}, global: {stubs: STUBS}})

    it('closes without asking when nothing was touched', async () => {
        const w = mountIt()
        await flushPromises()
        await close(w)
        expect(asked(w)).toBe(false)
        expect(closed(w)).toEqual([[false]])
    })

    it('asks after the servings were stepped', async () => {
        const w = mountIt()
        await flushPromises()
        w.findComponent(VNumberInput).vm.$emit('update:modelValue', 6)
        await close(w)
        expect(asked(w)).toBe(true)
    })

    it('asks after a rating was given', async () => {
        const w = mountIt()
        await flushPromises()
        w.findComponent(VRating).vm.$emit('update:modelValue', 4)
        await close(w)
        expect(asked(w)).toBe(true)
    })

    it('stays open on No and closes on Yes', async () => {
        const w = mountIt()
        await flushPromises()
        await w.get('textarea').setValue('good')
        await answersNoThenYes(w)
    })

    it('asks after a comment was typed', async () => {
        const w = mountIt()
        await flushPromises()
        await w.get('textarea').setValue('good')
        await close(w)
        expect(asked(w)).toBe(true)
    })
})

describe('UserSpaceCreateUserDialog', () => {
    const mountIt = () => mountPage(UserSpaceCreateUserDialog, {props: {modelValue: true}, global: {stubs: STUBS}})

    it('closes without asking when nothing was touched', async () => {
        const w = mountIt()
        await flushPromises()
        await close(w)
        expect(asked(w)).toBe(false)
        expect(closed(w)).toEqual([[false]])
    })

    it('stays open on No and closes on Yes', async () => {
        const w = mountIt()
        await flushPromises()
        await w.get('[data-test="create-user-username"] input').setValue('sam')
        await answersNoThenYes(w)
    })

    it('asks after a username was typed', async () => {
        const w = mountIt()
        await flushPromises()
        await w.get('[data-test="create-user-username"] input').setValue('sam')
        await close(w)
        expect(asked(w)).toBe(true)
    })

    it('asks after a group was chosen', async () => {
        const w = mountIt()
        await flushPromises()
        w.findComponent(VSelect).vm.$emit('update:modelValue', 1)
        await close(w)
        expect(asked(w)).toBe(true)
    })
})

describe('ModelMergeDialog', () => {
    // its items are filled in when it opens, so it is opened after it is mounted
    const mountIt = async () => {
        const w = mountPage(ModelMergeDialog, {
            props: {model: 'Food', source: [makeFood({name: 'Milk', id: 1}), makeFood({name: 'Butter', id: 2})], modelValue: false},
            global: {stubs: STUBS},
        })
        await w.setProps({modelValue: true})
        return w
    }

    it('closes without asking when nothing was touched', async () => {
        const w = await mountIt()
        await flushPromises()
        await close(w)
        expect(asked(w)).toBe(false)
        expect(closed(w)).toEqual([[false]])
    })

    it('stays open on No and closes on Yes', async () => {
        const w = await mountIt()
        await flushPromises()
        await w.get('.stub-pick').trigger('click')
        await answersNoThenYes(w)
    })

    it('asks after a target was picked', async () => {
        const w = await mountIt()
        await flushPromises()
        await w.get('.stub-pick').trigger('click')
        await close(w)
        expect(asked(w)).toBe(true)
    })

    it('asks after an item was left out of the merge', async () => {
        const w = await mountIt()
        await flushPromises()
        await w.findAll('input[type="checkbox"]').find(b => b.attributes('aria-label') !== 'Automate')!.setValue(false)
        await close(w)
        expect(asked(w)).toBe(true)
    })
})

describe('PantryBatchDialog', () => {
    const lots = [1, 2].map(id => ({id, food: {id, name: `Food ${id}`}, amount: 1, inventoryLocation: {id: 1, name: 'Shelf'}}))
    const mountIt = (mode: 'location' | 'expires') => mountPage(PantryBatchDialog, {props: {modelValue: true, mode, lots}, global: {stubs: STUBS}})

    it('closes without asking when nothing was touched', async () => {
        const w = mountIt('location')
        await flushPromises()
        await close(w)
        expect(asked(w)).toBe(false)
        expect(closed(w)).toEqual([[false]])
    })

    it('stays open on No and closes on Yes', async () => {
        const w = mountIt('location')
        await flushPromises()
        await w.get('.stub-pick').trigger('click')
        await answersNoThenYes(w)
    })

    it('asks after a location was picked', async () => {
        const w = mountIt('location')
        await flushPromises()
        await w.get('.stub-pick').trigger('click')
        await close(w)
        expect(asked(w)).toBe(true)
    })

    it('asks after a date was picked', async () => {
        const w = mountIt('expires')
        await flushPromises()
        await w.get('.stub-pick').trigger('click')
        await close(w)
        expect(asked(w)).toBe(true)
    })

    it('asks after a lot was left out', async () => {
        const w = mountIt('location')
        await flushPromises()
        await w.get('input[type="checkbox"]').setValue(false)
        await close(w)
        expect(asked(w)).toBe(true)
    })
})

describe('BatchAddToMealPlanDialog', () => {
    const mountIt = () => mountPage(BatchAddToMealPlanDialog, {
        props: {items: [{id: 1, name: 'Soup', servings: 4}, {id: 2, name: 'Salad', servings: 2}] as any, modelValue: true},
        global: {stubs: STUBS},
    })

    it('closes without asking when nothing was touched', async () => {
        const w = mountIt()
        await flushPromises()
        await close(w)
        expect(asked(w)).toBe(false)
        expect(closed(w)).toEqual([[false]])
    })

    it('stays open on No and closes on Yes', async () => {
        const w = mountIt()
        await flushPromises()
        await w.findAll('.stub-pick')[0].trigger('click')
        await answersNoThenYes(w)
    })

    it('asks after a date was picked', async () => {
        const w = mountIt()
        await flushPromises()
        await w.findAll('.stub-pick')[0].trigger('click')
        await close(w)
        expect(asked(w)).toBe(true)
    })

    it('asks after a meal type was picked', async () => {
        const w = mountIt()
        await flushPromises()
        await w.findAll('.stub-pick')[1].trigger('click')
        await close(w)
        expect(asked(w)).toBe(true)
    })
})
