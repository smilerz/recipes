import {describe, it, expect} from 'vitest'
import {defineComponent, h} from 'vue'
import {mount} from '@vue/test-utils'
import type {Keyword} from '@/openapi'
import {modelEditorEmits, modelEditorProps} from '@/composables/modelEditorProps'

// what every record editor takes and says: the item or its id, the defaults of a new one, whether it is in a dialog
const Probe = defineComponent({
    props: modelEditorProps<Keyword>(),
    emits: modelEditorEmits,
    setup: () => () => h('div'),
})

describe('modelEditorProps', () => {
    it('has no item, no id and no dialog unless it is given them', () => {
        const props = mount(Probe).props() as any

        expect(props.item).toBeNull()
        expect(props.itemId).toBeUndefined()
        expect(props.dialog).toBe(false)
        expect(props.itemDefaults).toEqual({})
    })

    it('takes an item, a numeric or text id, the defaults of a new item and the dialog flag', () => {
        expect((mount(Probe, {props: {item: {id: 3, name: 'x'} as Keyword}}).props() as any).item).toEqual({id: 3, name: 'x'})
        expect((mount(Probe, {props: {itemId: 7}}).props() as any).itemId).toBe(7)
        expect((mount(Probe, {props: {itemId: '7'}}).props() as any).itemId).toBe('7')
        expect((mount(Probe, {props: {itemDefaults: {name: 'd'} as Keyword}}).props() as any).itemDefaults).toEqual({name: 'd'})
        expect((mount(Probe, {props: {dialog: true}}).props() as any).dialog).toBe(true)
    })

    it('gives each editor its own defaults object, so filling one in cannot change another', () => {
        const first = mount(Probe).props() as any
        const second = mount(Probe).props() as any

        expect(first.itemDefaults).not.toBe(second.itemDefaults)
    })

    it('says what the editors say: created, saved, deleted, closed and changed state', () => {
        expect(modelEditorEmits).toEqual(['create', 'save', 'delete', 'close', 'changedState'])
    })
})
