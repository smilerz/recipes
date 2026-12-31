/**
 * TabStrip is the one tab strip of the app (editors, pages, drawers, dialogs): the tabs share the width unless told otherwise, none can be
 * changed while it loads, and where the strip is wider than the screen the side with more tabs fades out, with no arrow buttons.
 */
import {describe, expect, it} from 'vitest'
import {h} from 'vue'
import {mount} from '@vue/test-utils'
import {VTab} from 'vuetify/components'
import TabStrip from '@/components/common/TabStrip.vue'

const mountTabs = (props: Record<string, unknown> = {}) => mount(TabStrip, {
    props: {modelValue: 'a', ...props},
    slots: {default: () => [h(VTab, {value: 'a'}, () => 'A'), h(VTab, {value: 'b'}, () => 'B')]},
    attachTo: document.body,
})

describe('TabStrip', () => {
    it('shows its tabs sharing the width', () => {
        const w = mountTabs()
        expect(w.findAll('.v-tab').map(t => t.text())).toEqual(['A', 'B'])
        expect(w.getComponent({name: 'VTabs'}).props('grow')).toBe(true)
        expect(w.get('.v-tabs').classes()).toContain('v-tabs--grow')
    })

    it('can be changed only while nothing loads', async () => {
        expect(mountTabs().getComponent({name: 'VTabs'}).props('disabled')).toBe(false)
        expect(mountTabs({loading: true}).getComponent({name: 'VTabs'}).props('disabled')).toBe(true)

        const loading = mountTabs({loading: true})
        await loading.findAll('.v-tab')[1]!.trigger('click')
        expect(loading.emitted('update:modelValue')).toBeUndefined()
    })

    it('says which tab was picked', async () => {
        const w = mountTabs()
        await w.findAll('.v-tab')[1]!.trigger('click')
        expect(w.emitted('update:modelValue')).toEqual([['b']])
    })

    it('can leave the tabs their own width', () => {
        expect(mountTabs({grow: false}).getComponent({name: 'VTabs'}).props('grow')).toBe(false)
        expect(mountTabs({grow: false}).get('.v-tabs').classes()).not.toContain('v-tabs--grow')
    })

    // (the fade is drawn from the slide group's own state: show-arrows makes it say which side has more, and the arrows themselves are hidden)
    it('lets the slide group say which side has more, for the fade', () => {
        const w = mountTabs()
        expect(w.getComponent({name: 'VTabs'}).props('showArrows')).toBe(true)
        expect(w.html()).toMatch(/<div class="[^"]*\btab-strip\b/)
    })

    it('passes on what it is given (density, a class)', () => {
        const w = mountTabs({density: 'compact', class: 'mb-4'})
        expect(w.getComponent({name: 'VTabs'}).props('density')).toBe('compact')
        expect(w.html()).toMatch(/<div class="[^"]*\bmb-4\b/)
    })
})
