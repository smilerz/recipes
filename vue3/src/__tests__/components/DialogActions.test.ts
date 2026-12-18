/**
 * DialogActions is the footer of a dialog: its buttons sit in a bar that is pinned to the bottom of the scrolling dialog and, on mobile,
 * collapses to one small button while the content scrolls up away from the bottom.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {h, nextTick} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {VBtn} from 'vuetify/components'
import DialogActions from '@/components/dialogs/DialogActions.vue'
import {PAGE_SPAN_KEY} from '@/composables/usePageSpan'
import {setTestDisplay} from '../testDisplay'
import {makeScroller, removeScroller, scrollerHost, scrollTo} from '../scrollContainer'

function mountActions() {
    return mount(DialogActions, {
        slots: {default: '<button class="cancel">Cancel</button><button class="save">Save</button>'},
        attachTo: scrollerHost(),
        global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})]},
    })
}

it('puts the buttons of a page in its container and column, with the span the page provides, and a dialog\'s as they are', () => {
    const plugins = [createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})]
    const narrow = mount(DialogActions, {props: {page: true}, slots: {default: '<button/>'}, attachTo: scrollerHost(), global: {plugins, provide: {[PAGE_SPAN_KEY as symbol]: {md: 8}}}})
    const column = narrow.get('.dialog-actions').element.closest('.v-col')!

    expect(column.classList.contains('v-col--cols-md-8')).toBe(true)
    expect(column.closest('.v-container')).not.toBeNull()
    expect(mountActions().get('.dialog-actions').element.closest('.v-col')).toBeNull()
    // the buttons end at the edge of the column, with the card above: the dialog's side padding is not for a page
    expect(narrow.get('.dialog-actions').classes()).toContain('dialog-actions--page')
    expect(mountActions().get('.dialog-actions').classes()).not.toContain('dialog-actions--page')
})

beforeEach(() => {
    makeScroller()
})

afterEach(removeScroller)

describe('DialogActions', () => {
    // card actions make their buttons plain text by default, so a footer button's look depended on whether its dialog remembered a variant
    it('fills a button that says nothing about its variant, and leaves one that does as it is', () => {
        const w = mount(DialogActions, {
            slots: {default: () => [h(VBtn, {class: 'save', color: 'success'}, () => 'Save'), h(VBtn, {class: 'dismiss', variant: 'tonal'}, () => 'Cancel')]},
            attachTo: scrollerHost(),
            global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})]},
        })

        expect(w.get('.save').classes()).toContain('v-btn--variant-flat')
        expect(w.get('.dismiss').classes()).toContain('v-btn--variant-tonal')
    })

    it('can take no more room than its buttons need', () => {
        const w = mount(DialogActions, {props: {compact: true}, slots: {default: '<button/>'}, attachTo: scrollerHost(),
            global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})]}})
        expect(w.get('.v-card-actions').classes()).toContain('dialog-actions--compact')
        expect(mountActions().get('.v-card-actions').classes()).not.toContain('dialog-actions--compact')
    })

    it('shows the buttons it is given in a bar at the bottom of the dialog', () => {
        const w = mountActions()
        expect(w.find('.chrome-bar--bottom .v-card-actions .cancel').exists()).toBe(true)
        expect(w.find('.chrome-bar--bottom .v-card-actions .save').exists()).toBe(true)
    })

    it('keeps its buttons working', async () => {
        const onSave = vi.fn()
        const w = mount(DialogActions, {
            slots: {default: () => h('button', {class: 'save', onClick: onSave}, 'Save')},
            attachTo: scrollerHost(),
            global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})]},
        })
        await w.get('.save').trigger('click')
        expect(onSave).toHaveBeenCalledTimes(1)
    })

    it('collapses on mobile while the content scrolls down, and is full at the very bottom', async () => {
        setTestDisplay({mobileBreakpoint: 9999})
        const w = mountActions()
        await scrollTo(200)
        expect(w.find('.chrome-bar').classes()).toContain('chrome-bar--collapsed')
        await scrollTo(500)
        expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
    })

    it('stays pinned on desktop, with a divider while there is more content below', async () => {
        setTestDisplay({mobileBreakpoint: 0})
        const w = mountActions()
        await nextTick()
        expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
        expect(w.find('.chrome-bar').classes()).toContain('chrome-bar--divider')
    })
})
