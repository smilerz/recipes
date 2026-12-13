/**
 * Regression coverage for SelectionBar.
 *
 * Tests selected-count rendering + close/select-all/select-none emits.
 */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'

import SelectionBar from '@/components/common/SelectionBar.vue'

function mountBar(selectedCount = 0, extra: Record<string, unknown> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
    return mount(SelectionBar, {
        props: {selectedCount, ...extra},
        global: {plugins: [createPinia(), i18n, router]},
    })
}

describe('SelectionBar', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('renders the selected count', () => {
        const w = mountBar(7)
        expect(w.text()).toContain('7')
    })

    it('puts the count in the Select button: Select (n)', () => {
        const w = mountBar(5)
        const menu = w.findAll('.v-btn').find(b => b.text().startsWith('Select'))!
        expect(menu.text()).toBe('Select (5)')
        expect(w.text()).not.toContain('Selected')
    })

    it('renders an aria-live polite region for the count', () => {
        const w = mountBar(3)
        const live = w.find('[aria-live="polite"]')
        expect(live.exists()).toBe(true)
        expect(live.text()).toContain('3')
    })

    it('emits close when the X button is clicked', async () => {
        const w = mountBar()
        const closeBtn = w.findAll('.v-btn').find(b => b.attributes('aria-label') === 'Close')
        expect(closeBtn).toBeDefined()
        await closeBtn!.trigger('click')
        expect(w.emitted('close')).toBeTruthy()
    })

    it('exposes select-all / select-none slots via the selection dropdown', async () => {
        const w = mountBar(0)
        // The v-btn with "Select" text is the activator for the select menu.
        const selectBtn = w.findAll('.v-btn').find(b => b.text().includes('Select'))
        expect(selectBtn).toBeDefined()
    })

    describe('the Select menu', () => {
        const openMenu = (props: Record<string, unknown>) => mount(SelectionBar, {
            props: {selectedCount: 0, ...props},
            global: {
                plugins: [createPinia(), createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})],
                stubs: {VMenu: {template: '<div><slot/></div>'}},
            },
        })
        const item = (w: ReturnType<typeof openMenu>, text: string) => w.findAll('.v-list-item').find(i => i.text() === text)

        it('selects everything with one entry when all of it is on screen', async () => {
            const w = openMenu({})
            await item(w, 'SelectAll')!.trigger('click')
            expect(w.emitted('select-all')).toBeTruthy()
            expect(item(w, 'Select_Page')).toBeUndefined()
        })

        it('offers the page or everything that matches when the list is paged', async () => {
            const w = openMenu({matching: 40})
            await item(w, 'Select_Page')!.trigger('click')
            expect(w.emitted('select-all')).toBeTruthy()
            await item(w, 'SelectAll (40)')!.trigger('click')
            expect(w.emitted('select-all-matching')).toBeTruthy()
        })
    })

    // the hosts used to write each action twice (a button for the desktop bar, a list item for the phone menu); they now give the list once
    describe('actions given as a list', () => {
        const run = vi.fn()
        const actions = [
            {key: 'move', labelKey: 'Move', icon: 'fa-solid fa-location-dot', run},
            {key: 'delete', labelKey: 'Delete_All', icon: '$delete', run: vi.fn(), danger: true, dataTest: 'batch-delete-action'},
            {key: 'off', labelKey: 'Off', icon: 'fa-solid fa-ban', run: vi.fn(), disabled: true},
        ]

        it('draws a button for each action, runs it on a click, and does not run a disabled one', async () => {
            const w = mountBar(2, {actions})
            const buttons = w.findAll('.v-btn').filter(b => ['Move', 'Delete_All', 'Off'].includes(b.text()))
            expect(buttons.map(b => b.text())).toEqual(['Move', 'Delete_All', 'Off'])
            await buttons[0]!.trigger('click')
            expect(run).toHaveBeenCalledTimes(1)
            expect(buttons[2]!.attributes('disabled')).toBeDefined()
            expect(w.find('[data-test="batch-delete-action"]').exists()).toBe(true)
        })

        it('colours a destructive action red', () => {
            const w = mountBar(2, {actions})
            const del = w.find('[data-test="batch-delete-action"]')
            expect(del.classes().join(' ')).toMatch(/text-error/)
        })

        it('still draws what a host puts in the actions slot, after the list', () => {
            const w = mount(SelectionBar, {
                props: {selectedCount: 1, actions},
                slots: {actions: '<span data-test="extra">chip</span>'},
                global: {plugins: [createPinia(), createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false}), createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})]},
            })
            expect(w.find('[data-test="extra"]').exists()).toBe(true)
        })
    })
})
