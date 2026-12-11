/**
 * EditorTabs is the tab strip of an editor or a page of tabs: the tabs share the width, and none can be changed while it loads.
 */
import {describe, expect, it} from 'vitest'
import {h} from 'vue'
import {mount} from '@vue/test-utils'
import {VTab} from 'vuetify/components'
import EditorTabs from '@/components/common/EditorTabs.vue'

const mountTabs = (props: Record<string, unknown> = {}) => mount(EditorTabs, {
    props: {modelValue: 'a', ...props},
    slots: {default: () => [h(VTab, {value: 'a'}, () => 'A'), h(VTab, {value: 'b'}, () => 'B')]},
    attachTo: document.body,
})

describe('EditorTabs', () => {
    it('shows its tabs sharing the width', () => {
        const w = mountTabs()
        expect(w.findAll('.v-tab').map(t => t.text())).toEqual(['A', 'B'])
        expect(w.getComponent({name: 'VTabs'}).props('grow')).toBe(true)
    })

    it('can be changed only while nothing loads', async () => {
        expect(mountTabs().getComponent({name: 'VTabs'}).props('disabled')).toBe(false)
        expect(mountTabs({loading: true}).getComponent({name: 'VTabs'}).props('disabled')).toBe(true)
    })

    it('says which tab was picked', async () => {
        const w = mountTabs()
        await w.findAll('.v-tab')[1]!.trigger('click')
        expect(w.emitted('update:modelValue')).toEqual([['b']])
    })
})
