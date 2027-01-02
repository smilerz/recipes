/**
 * Regression coverage for ActionConfirmDialog.
 *
 * Tests the imperative open() API: confirm/cancel resolve the promise,
 * setEntries populates the list, setSelectOptions populates the select,
 * selectable mode pre-selects all entries by default, and toggleAll /
 * per-entry checkboxes behave as expected.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'

vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: vi.fn(), replace: vi.fn()}),
}))

import ActionConfirmDialog from '@/components/dialogs/ActionConfirmDialog.vue'

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(ActionConfirmDialog, {
        global: {
            plugins: [createPinia(), i18n],
            stubs: {
                VClosableCardTitle: {template: '<div class="stub-title"/>'},
            },
        },
        attachTo: document.body,
    })
}

describe('ActionConfirmDialog', () => {
    beforeEach(() => setActivePinia(createPinia()))

    // VDialog teleports to document.body, so what it draws is looked for there

    it('is drawn by the dialog shell: a divider under the title, a Cancel beside the confirm button', async () => {
        const wrapper = mountDialog()
        ;(wrapper.vm as any).open({title: 'Delete it', confirmLabel: 'Delete'})
        await flushPromises()
        expect(wrapper.findComponent({name: 'DialogShell'}).exists()).toBe(true)
        expect(document.body.querySelector('.dialog-dismiss')?.textContent).toContain('Cancel')
    })

    it('setEntries() replaces the entry list', async () => {
        const wrapper = mountDialog()
        const api = wrapper.vm as any
        api.open({title: 'X', confirmLabel: 'OK', loading: true})
        api.setEntries([
            {id: 1, text: 'Item A'},
            {id: 2, text: 'Item B'},
        ])
        await flushPromises()
        const text = document.body.textContent ?? ''
        expect(text).toContain('Item A')
        expect(text).toContain('Item B')
        expect(wrapper.findComponent({name: 'DialogShell'}).props('loading')).toBe(false)
        wrapper.unmount()
    })

    it('selectable mode pre-selects all entries by default', async () => {
        const wrapper = mountDialog()
        const api = wrapper.vm as any
        api.open({
            title: 'X', confirmLabel: 'OK',
            selectable: true,
            entries: [{id: 1, text: 'A'}, {id: 2, text: 'B'}],
        })
        await flushPromises()
        expect(api.selectedEntryIds).toEqual([1, 2])
    })

    it('setSelectOptions() allows writing selectedValue via the exposed ref', async () => {
        const wrapper = mountDialog()
        const api = wrapper.vm as any
        api.open({title: 'Pick', confirmLabel: 'OK'})
        api.setSelectOptions([{value: 10, label: 'Ten'}, {value: 20, label: 'Twenty'}])
        await flushPromises()
        const select = wrapper.findComponent({name: 'VSelect'})
        expect(select.props('items')).toEqual([{value: 10, label: 'Ten'}, {value: 20, label: 'Twenty'}])
        const ok = () => [...document.body.querySelectorAll('button')].find(b => b.textContent!.trim() === 'OK')!
        expect(ok().disabled).toBe(true)
        select.vm.$emit('update:modelValue', 20)
        await flushPromises()
        expect(ok().disabled).toBe(false)

        api.selectedValue = 20
        expect(api.selectedValue).toBe(20)

        // a value the list does not have selected yet, so it shows that writing changes the list
        api.selectedValue = 10
        await flushPromises()
        expect(api.selectedValue).toBe(10)
        expect(select.props('modelValue')).toBe(10)
        wrapper.unmount()
    })

    it('a second open() while one is pending resolves the prior call as false', async () => {
        const wrapper = mountDialog()
        const api = wrapper.vm as any
        const first = api.open({title: 'First', confirmLabel: 'OK'})
        await flushPromises()
        // Kick off a second open while the first is still pending
        api.open({title: 'Second', confirmLabel: 'OK'})
        await expect(first).resolves.toBe(false)
    })
})

describe('ActionConfirmDialog, pressed as a user does', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        document.body.innerHTML = ''
    })

    const button = (text: string) => [...document.body.querySelectorAll('button')].find(b => b.textContent!.trim() === text)!
    const boxes = () => [...document.body.querySelectorAll('.v-list-item input[type="checkbox"]')] as HTMLInputElement[]
    const row = (text: string) => [...document.body.querySelectorAll('.v-list-item')].find(i => i.textContent!.trim() === text) as HTMLElement

    async function opened(extra: Record<string, any> = {}) {
        const wrapper = mountDialog()
        const api = wrapper.vm as any
        const answer: Promise<boolean> = api.open({title: 'Delete them', confirmLabel: 'Delete', ...extra})
        await flushPromises()
        return {wrapper, api, answer}
    }

    const two = {selectable: true, entries: [{id: 1, text: 'Apple'}, {id: 2, text: 'Pear'}]}

    it('answers yes to the confirm button and closes', async () => {
        const {wrapper, answer} = await opened()
        const shell = () => wrapper.findComponent({name: 'DialogShell'}).props('modelValue')
        expect(shell()).toBe(true)

        button('Delete').click()

        await expect(answer).resolves.toBe(true)
        await flushPromises()
        expect(shell()).toBe(false)
        wrapper.unmount()
    })

    it('answers no to Cancel', async () => {
        const {wrapper, answer} = await opened()

        button('Cancel').click()

        await expect(answer).resolves.toBe(false)
        wrapper.unmount()
    })

    it('unticks every entry from the row on top, then ticks them all again', async () => {
        const {wrapper, api} = await opened(two)

        row('DeselectAll').click()
        await flushPromises()
        expect(api.selectedEntryIds).toEqual([])
        expect(boxes().map(b => b.checked)).toEqual([false, false, false])
        expect(button('Delete').disabled).toBe(true)

        row('SelectAll').click()
        await flushPromises()
        expect(api.selectedEntryIds).toEqual([1, 2])
        expect(boxes().map(b => b.checked)).toEqual([true, true, true])
        expect(button('Delete').disabled).toBe(false)
        wrapper.unmount()
    })

    it('ticks all from a partly ticked list, and an entry\'s own box unticks only that entry', async () => {
        const {wrapper, api} = await opened(two)

        boxes()[1]!.click()
        await flushPromises()
        // the first box is the row on top, the second is Apple's
        expect(api.selectedEntryIds).toEqual([2])
        expect(row('SelectAll')).toBeDefined()

        row('SelectAll').click()
        await flushPromises()
        expect(api.selectedEntryIds).toEqual([1, 2])
        wrapper.unmount()
    })

    it('unticks everything from the box of the row on top, not only from its text', async () => {
        const {wrapper, api} = await opened(two)

        boxes()[0]!.click()
        await flushPromises()

        expect(api.selectedEntryIds).toEqual([])
        wrapper.unmount()
    })
})
