/**
 * SettingsSaveBar is the Save of a settings section: it can be pressed once something changed, says so, and asks before the page is left
 * (or closed) with changes that are not saved.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'

const guards: Array<() => unknown> = []
vi.mock('vue-router', () => ({onBeforeRouteLeave: (fn: () => unknown) => { guards.push(fn) }}))

import SettingsSaveBar from '@/components/settings/SettingsSaveBar.vue'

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
    beforeEach(() => { guards.length = 0; answer = true })

    it('has Save disabled and says nothing while there is nothing to save', () => {
        const w = mountBar()
        expect(w.get('button').attributes('disabled')).toBeDefined()
        expect(w.text()).not.toContain('unsaved')
    })

    it('has Save enabled and says there are unsaved changes once something changed, and Save asks the section to save', async () => {
        const w = mountBar({dirty: true})
        expect(w.text()).toContain('unsaved')
        await w.get('button').trigger('click')
        expect(w.emitted('save')).toHaveLength(1)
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
