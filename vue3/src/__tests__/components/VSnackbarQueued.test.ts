/**
 * The snackbar shows the queued messages one after another.
 * Regression coverage written after the code, not test-first.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount, type VueWrapper} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import VSnackbarQueued from '@/components/display/VSnackbarQueued.vue'
import {MessageType, useMessageStore} from '@/stores/MessageStore'

let wrapper: VueWrapper<any>

function setup() {
    const pinia = createPinia()
    setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    wrapper = mount(VSnackbarQueued, {attachTo: document.body, global: {plugins: [pinia, i18n], stubs: {MessageListDialog: true}}})
    return useMessageStore()
}

const content = () => document.body.querySelector('.v-snackbar__content')?.textContent?.trim()
const button = (label: string) => [...document.body.querySelectorAll<HTMLElement>('.v-snackbar__actions button')]
    .find(b => b.textContent?.trim() === label || b.getAttribute('aria-label') === label)!
const open = () => wrapper.findComponent({name: 'VSnackbar'}).props('modelValue')

async function press(label: string) {
    button(label).click()
    await flushPromises()
}

describe('VSnackbarQueued', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => {
        wrapper.unmount()
        vi.useRealTimers()
        document.body.innerHTML = ''
        localStorage.clear()
    })

    it('shows the oldest message for its time, then the next one, then nothing', async () => {
        const store = setup()
        store.addMessage(MessageType.INFO, 'first', 1000)
        store.addMessage(MessageType.INFO, 'second', 2000)
        await flushPromises()
        expect(content()).toBe('first')

        await vi.advanceTimersByTimeAsync(900)
        expect(content()).toBe('first')

        await vi.advanceTimersByTimeAsync(200)
        expect(content()).toBe('second')
        expect(open()).toBe(true)
        expect(store.snackbarQueue).toHaveLength(1)

        await vi.advanceTimersByTimeAsync(2100)
        expect(store.snackbarQueue).toHaveLength(0)
        expect(open()).toBe(false)
    })

    it("Next goes on to the following message, which the previous message's timer does not remove", async () => {
        const store = setup()
        store.addMessage(MessageType.INFO, 'first', 10000, {a: 1})
        store.addMessage(MessageType.INFO, 'second', 10000, {a: 1})
        await flushPromises()
        await vi.advanceTimersByTimeAsync(6000)

        await press('Next (1)')
        expect(content()).toBe('second')
        expect(button('Close')).toBeDefined()

        // past the time the first one would have run out
        await vi.advanceTimersByTimeAsync(6000)
        expect(store.snackbarQueue.map(m => m.msg.text)).toEqual(['second'])
    })

    it('the close icon removes the last message and hides the snackbar', async () => {
        const store = setup()
        store.addMessage(MessageType.INFO, 'only', 5000)
        await flushPromises()

        await press('Close')

        expect(store.snackbarQueue).toHaveLength(0)
        expect(open()).toBe(false)
    })

    it('the action button runs the action once and goes on to the following message', async () => {
        const store = setup()
        const callback = vi.fn()
        store.addMessage(MessageType.SUCCESS, 'undoable', 10000, {}, {label: 'Undo', callback})
        store.addMessage(MessageType.INFO, 'second', 10000)
        await flushPromises()

        await press('Undo')

        expect(callback).toHaveBeenCalledTimes(1)
        expect(content()).toBe('second')
        expect(store.snackbarQueue.map(m => m.msg.text)).toEqual(['second'])
    })
})
