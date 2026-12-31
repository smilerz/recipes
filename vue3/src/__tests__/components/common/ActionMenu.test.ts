/**
 * Regression coverage for ActionMenu.
 *
 * Tests the quick-actions rendering, resolveColor logic (isActive +
 * colorResolver + toggle state), action emit on click, and visibility
 * filtering.
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'
import type {ActionDef, ModelItem} from '@/composables/modellist/types'

import ActionMenu from '@/components/common/ActionMenu.vue'

function mountMenu(props: {
    item?: ModelItem
    actionDefs?: ActionDef[]
    quickActionKeys?: string[]
    getToggleState?: (a: ActionDef, i: ModelItem) => boolean
}, attachTo?: HTMLElement) {
    const item: ModelItem = props.item ?? ({id: 1, name: 'Item'} as any)
    const actionDefs = props.actionDefs ?? []
    const groupedActionDefs = new Map<string, ActionDef[]>()
    for (const def of actionDefs) {
        const g = def.group ?? ''
        if (!groupedActionDefs.has(g)) groupedActionDefs.set(g, [])
        groupedActionDefs.get(g)!.push(def)
    }

    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
    return mount(ActionMenu, {
        attachTo,
        props: {
            item,
            actionDefs,
            groupedActionDefs,
            getToggleState: props.getToggleState ?? (() => false),
            quickActionKeys: props.quickActionKeys ?? [],
        },
        global: {
            plugins: [createPinia(), i18n, router],
        },
    })
}

describe('ActionMenu', () => {
    beforeEach(() => setActivePinia(createPinia()))

    describe('quick actions', () => {
        it('renders quick-action buttons for each key in quickActionKeys', () => {
            const actionDefs: ActionDef[] = [
                {key: 'edit', labelKey: 'Edit', icon: 'fa-pen'} as any,
                {key: 'delete', labelKey: 'Delete', icon: 'fa-trash', isDanger: true} as any,
                {key: 'pin', labelKey: 'Pin', icon: 'fa-pin'} as any,
            ]
            const w = mountMenu({actionDefs, quickActionKeys: ['edit', 'delete']})
            // 2 quick buttons + 1 menu button = 3
            expect(w.findAll('.v-btn').length).toBeGreaterThanOrEqual(3)
        })

        it('quick-action keys that are invisible via action.visible() are filtered out', () => {
            const actionDefs: ActionDef[] = [
                {
                    key: 'edit', labelKey: 'Edit', icon: 'fa-pen',
                    visible: () => false,
                } as any,
            ]
            const w = mountMenu({actionDefs, quickActionKeys: ['edit']})
            // Just the menu button — the quick button was hidden
            expect(w.findAll('.v-btn').length).toBe(1)
        })

        it('emits action with (key, item) when a quick-action button is clicked', async () => {
            const actionDefs: ActionDef[] = [
                {key: 'edit', labelKey: 'Edit', icon: 'fa-pen'} as any,
            ]
            const item: ModelItem = {id: 42, name: 'X'} as any
            const w = mountMenu({actionDefs, quickActionKeys: ['edit'], item})
            const btn = w.findAll('.v-btn')[0]
            await btn.trigger('click')
            expect(w.emitted('action')).toBeTruthy()
            expect(w.emitted('action')![0]).toEqual(['edit', item])
        })

        it('quick-action resolves color via action.colorResolver when provided', () => {
            const actionDefs: ActionDef[] = [
                {
                    key: 'edit', labelKey: 'Edit', icon: 'fa-pen',
                    colorResolver: (item: ModelItem) => (item as any).special ? 'success' : 'grey',
                } as any,
            ]
            const w1 = mountMenu({actionDefs, quickActionKeys: ['edit'], item: {id: 1, special: true} as any})
            const w2 = mountMenu({actionDefs, quickActionKeys: ['edit'], item: {id: 2, special: false} as any})
            expect(w1.html()).toContain('text-success')
            expect(w2.html()).toContain('text-grey')
        })

        it('quick-action resolves color from active/inactive for toggle actions', () => {
            const actionDefs: ActionDef[] = [
                {
                    key: 'pin', labelKey: 'Pin', icon: 'fa-pin',
                    isToggle: true, toggleField: 'pinned',
                    activeColor: 'warning', inactiveColor: 'grey',
                } as any,
            ]
            const getToggleState = (a: ActionDef, item: ModelItem) => !!(item as any).pinned
            const w = mountMenu({actionDefs, quickActionKeys: ['pin'], item: {id: 1, pinned: true} as any, getToggleState})
            expect(w.html()).toContain('text-warning')
        })
    })

    describe('full menu', () => {
        it('renders an always-visible $menu button even with no quick actions', () => {
            const w = mountMenu({actionDefs: [], quickActionKeys: []})
            expect(w.findAll('.v-btn').length).toBe(1)
        })
    })

    // a delete shown as a button on the row, not only in the menu, is red too
    it('colours a destructive quick action red', () => {
        const w = mountMenu({
            actionDefs: [{key: 'delete', labelKey: 'Delete', icon: '$delete', isDanger: true} as ActionDef],
            quickActionKeys: ['delete'],
        })
        const icon = w.find('button[aria-label="Delete"] .v-icon')
        expect(icon.classes()).toContain('text-error')
    })
})

describe('ActionMenu quick-action buttons and dropdown', () => {
    const mounted: {unmount: () => void}[] = []
    beforeEach(() => setActivePinia(createPinia()))
    afterEach(() => {
        mounted.splice(0).forEach(w => w.unmount())
        document.body.innerHTML = ''
    })

    const DEFS = [
        {key: 'edit', labelKey: 'Edit', icon: 'fa-solid fa-pen', group: ''},
        {key: 'pin', labelKey: 'Pin', icon: 'fa-solid fa-thumbtack', group: '', isToggle: true, activeColor: 'warning', inactiveColor: 'grey'},
        {key: 'hidden', labelKey: 'Hidden', icon: 'fa-solid fa-eye', group: 'Manage', visible: () => false},
        {key: 'merge', labelKey: 'Merge', icon: 'fa-solid fa-code-merge', group: 'Manage'},
        {key: 'delete', labelKey: 'Delete', icon: 'fa-solid fa-trash', group: 'Danger', isDanger: true},
    ] as any[]

    it('draws one button for each quick action, in the order of the keys, then the menu button', () => {
        const w = mountMenu({actionDefs: DEFS, quickActionKeys: ['delete', 'edit', 'no-such-key']})
        expect(w.findAll('.v-btn').map(b => b.attributes('aria-label'))).toEqual(['Delete', 'Edit', 'Actions'])
    })

    async function openMenu(item: any = {id: 9, name: 'Item'}) {
        const w = mountMenu({item, actionDefs: DEFS, getToggleState: (_a, i) => !!(i as any).pinned}, document.body)
        mounted.push(w)
        await flushPromises()
        await w.get('[aria-label="Actions"]').trigger('click')
        await flushPromises()
        const list = () => document.body.querySelector('.v-overlay--active .v-list')
        const entry = (label: string) => Array.from(list()!.querySelectorAll<HTMLElement>('.v-list-item')).find(el => el.textContent?.trim() === label)!
        return {w, list, entry}
    }

    it('lists the visible actions under their groups, with a line between groups', async () => {
        const {list} = await openMenu()
        const drawn = Array.from(list()!.children).map(el => {
            if (el.classList.contains('v-divider')) return '---'
            if (el.classList.contains('v-list-subheader')) return `[${el.textContent?.trim()}]`
            return el.textContent?.trim()
        })
        expect(drawn).toEqual(['Edit', 'Pin', '---', '[Manage]', 'Merge', '---', '[Danger]', 'Delete'])
    })

    it('colours the destructive entry red and a toggle by its state', async () => {
        const {entry} = await openMenu({id: 9, name: 'Item', pinned: true})
        expect(entry('Delete').classList).toContain('text-error')
        expect(entry('Merge').classList).not.toContain('text-error')
        expect(entry('Pin').querySelector('.v-icon')!.classList).toContain('text-warning')
    })

    it.each(['Merge', 'Pin'])('tells the page when %s is picked, once, and closes', async (label) => {
        const item = {id: 9, name: 'Item'}
        const {w, entry} = await openMenu(item)
        const menu = w.findComponent({name: 'VMenu'})
        expect(menu.props('modelValue')).toBe(true)

        entry(label).click()
        await flushPromises()

        expect(w.emitted('action')).toEqual([[label.toLowerCase(), item]])
        expect(menu.props('modelValue')).toBe(false)
    })
})
