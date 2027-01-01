/**
 * SettingsSaveBar is the Save of a settings section: it can be pressed once something changed, says so, and asks before the page is left
 * (or closed) with changes that are not saved.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'

const guards: Array<() => unknown> = []
const updateGuards: Array<(to: {path: string}, from: {path: string}) => unknown> = []
vi.mock('vue-router', () => ({onBeforeRouteLeave: (fn: () => unknown) => { guards.push(fn) }, onBeforeRouteUpdate: (fn: any) => { updateGuards.push(fn) }}))

import SettingsSaveBar from '@/components/settings/SettingsSaveBar.vue'
import DialogActions from '@/components/dialogs/DialogActions.vue'

let answer = true
const ConfirmStub = defineComponent({
    name: 'ActionConfirmDialog',
    setup(_, {expose}) {
        expose({open: vi.fn(() => Promise.resolve(answer))})
        return () => h('div', {class: 'confirm-stub'})
    },
})

function mountBar(props: Record<string, unknown> = {}) {
    return mount(SettingsSaveBar, {
        props: {dirty: false, ...props},
        global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {Save: 'Save', unsaved: 'unsaved'}}, missingWarn: false, fallbackWarn: false})], stubs: {ActionConfirmDialog: ConfirmStub}},
    })
}

describe('SettingsSaveBar', () => {
    beforeEach(() => { guards.length = 0; updateGuards.length = 0; answer = true })

    it('has Save disabled while there is nothing to save', () => {
        const w = mountBar()
        expect(w.get('button').attributes('disabled')).toBeDefined()
    })

    it('has Save enabled once something changed, shown by the button alone, and Save asks the section to save', async () => {
        const w = mountBar({dirty: true})
        expect(w.text()).not.toContain('unsaved')
        expect(w.get('button').attributes('disabled')).toBeUndefined()
        await w.get('button').trigger('click')
        expect(w.emitted('save')).toHaveLength(1)
    })

    // Save is an action of the page: it sits in the footer row that stays in reach, as on the editors
    it('has Save in a footer bar', () => {
        const w = mountBar({dirty: true})
        // DialogActions is that footer row
        expect(w.findComponent(DialogActions).findAll('button').map(b => b.text())).toEqual(['Save'])
    })

    it('lets the page be left without asking when nothing changed', async () => {
        mountBar()
        expect(await guards[0]!()).toBe(true)
    })

    it('asks before the page is left with unsaved changes, and stays on a no', async () => {
        mountBar({dirty: true})
        answer = false
        expect(await guards[0]!()).toBe(false)
        answer = true
        expect(await guards[0]!()).toBe(true)
    })

    it('asks before moving to another address of the same page, not for a change of the query alone', async () => {
        mountBar({dirty: true})
        answer = false

        expect(await updateGuards[0]!({path: '/settings/a'}, {path: '/settings/a'})).toBe(true)
        expect(await updateGuards[0]!({path: '/settings/b'}, {path: '/settings/a'})).toBe(false)
    })

    it('warns when the browser tab is closed with unsaved changes, and not otherwise', () => {
        const dirty = mountBar({dirty: true})
        const event = new Event('beforeunload', {cancelable: true})
        window.dispatchEvent(event)
        expect(event.defaultPrevented).toBe(true)
        dirty.unmount()

        const clean = mountBar()
        const second = new Event('beforeunload', {cancelable: true})
        window.dispatchEvent(second)
        expect(second.defaultPrevented).toBe(false)
        clean.unmount()
    })
})
