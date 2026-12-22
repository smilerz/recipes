/**
 * A dialog notices the user's own edits and asks before throwing them away, so no dialog wires `dirty` by hand. An explicit `dirty` still wins:
 * true always asks, false never does (a search box or a dialog that applies at once is not unsaved input).
 */
import {afterEach, beforeEach, describe, expect, it} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import DialogShell from '@/components/dialogs/DialogShell.vue'
import {useDialogEdits} from '@/composables/useDialogEdits'
import {setTestDisplay} from '../testDisplay'
import {removeScroller} from '../scrollContainer'

const VDialogStub = {inheritAttrs: false, template: '<div class="dialog-stub" v-bind="$attrs"><slot /></div>'}

// a shared input of ours, reporting a change the page cannot see as an event (what ModelSelect does when something is picked)
const PickerStub = defineComponent({
    setup() {
        const {markEdited} = useDialogEdits()
        return () => h('button', {class: 'pick', onClick: markEdited}, 'pick')
    },
})
const CleanerStub = defineComponent({
    setup() {
        const {markClean} = useDialogEdits()
        return () => h('button', {class: 'clean', onClick: markClean}, 'saved')
    },
})

const actions = {actions: () => [h('button', {class: 'save'}, 'Save')]}
const body = {default: () => [h('input', {class: 'text', type: 'text'}), h('input', {class: 'tick', type: 'checkbox'}), h('div', {class: 'v-autocomplete'}, [h('input', {class: 'search'})]), h(PickerStub), h(CleanerStub)]}

function mountShell(props: Record<string, unknown> = {}) {
    return mount(DialogShell, {
        props: {modelValue: true, title: 'Add', ...props},
        slots: {...body, ...actions},
        attachTo: document.body,
        global: {
            plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {Cancel: 'Cancel', Close: 'Close'}}, missingWarn: false, fallbackWarn: false})],
            stubs: {VDialog: VDialogStub},
        },
    })
}

describe('DialogShell notices edits itself', () => {
    let w: ReturnType<typeof mountShell>
    beforeEach(() => setTestDisplay({mobileBreakpoint: 9999}))
    afterEach(() => {
        w?.unmount()
        removeScroller()
    })

    const cancel = async () => { await w.get('.chrome-bar--bottom .dialog-dismiss').trigger('click'); await flushPromises() }
    const closed = () => (w.emitted('update:modelValue') ?? []).some(e => e[0] === false)
    const asked = () => w.findComponent({name: 'ActionConfirmDialog'}).exists()

    it('closes at once when nothing was touched', async () => {
        w = mountShell()
        await cancel()

        expect(closed()).toBe(true)
        expect(asked()).toBe(false)
    })

    it('asks before closing once something was typed', async () => {
        w = mountShell()
        await w.get('.text').trigger('input')
        await cancel()

        expect(asked()).toBe(true)
        expect(closed()).toBe(false)
    })

    it('counts a ticked box', async () => {
        w = mountShell()
        await w.get('.tick').trigger('change')
        await cancel()

        expect(asked()).toBe(true)
    })

    it('does not count typing in the search box of a dropdown', async () => {
        w = mountShell()
        await w.get('.search').trigger('input')
        await cancel()

        expect(closed()).toBe(true)
    })

    it('counts a change one of our shared inputs reports', async () => {
        w = mountShell()
        await w.get('.pick').trigger('click')
        await cancel()

        expect(asked()).toBe(true)
        expect(closed()).toBe(false)
    })

    it('forgets the edits once a dialog that stays open says it saved', async () => {
        w = mountShell()
        await w.get('.text').trigger('input')
        await w.get('.clean').trigger('click')
        await cancel()

        expect(closed()).toBe(true)
    })

    it('starts clean every time it is opened', async () => {
        w = mountShell()
        await w.get('.text').trigger('input')
        await w.setProps({modelValue: false})
        await w.setProps({modelValue: true})
        await cancel()

        expect(closed()).toBe(true)
    })

    it('never asks when told dirty is false, whatever was typed', async () => {
        w = mountShell({dirty: false})
        await w.get('.text').trigger('input')
        await cancel()

        expect(closed()).toBe(true)
    })

    it('always asks when told dirty is true, even with nothing typed', async () => {
        w = mountShell({dirty: true})
        await cancel()

        expect(asked()).toBe(true)
        expect(closed()).toBe(false)
    })

    // a Close button means nothing is pending (a search, a share link, an export's options): typing there is not unsaved input
    it('does not watch a dialog whose way out is Close', async () => {
        w = mountShell({dismiss: 'close'})
        await w.get('.text').trigger('input')
        await w.get('.chrome-bar--bottom .dialog-dismiss').trigger('click')
        await flushPromises()

        expect(closed()).toBe(true)
        expect(asked()).toBe(false)
    })

    it('watches a dialog that has its own way out too', async () => {
        w = mountShell({dismiss: 'none'})
        await w.get('.text').trigger('input')
        w.findComponent(VDialogStub).vm.$emit('update:modelValue', false)
        await flushPromises()

        expect(asked()).toBe(true)
        expect(closed()).toBe(false)
    })

    it('lets the dialog around it say what was entered is saved while it stays open', async () => {
        w = mountShell()
        await w.get('.text').trigger('input')
        ;(w.vm as any).markClean()
        await cancel()

        expect(closed()).toBe(true)
    })

    it('still asks in a Close dialog that is told dirty', async () => {
        w = mountShell({dismiss: 'close', dirty: true})
        await w.get('.chrome-bar--bottom .dialog-dismiss').trigger('click')
        await flushPromises()

        expect(asked()).toBe(true)
    })
})
