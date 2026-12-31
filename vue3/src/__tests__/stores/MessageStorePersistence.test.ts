/**
 * The message log is kept in local storage, so it is still there on the next visit.
 * Regression coverage written after the code, not test-first.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createApp, nextTick} from 'vue'
import {createPinia, setActivePinia} from 'pinia'
import {MessageType, useMessageStore} from '@/stores/MessageStore'

vi.mock('vue-i18n', async () => {
    const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
    return {...actual, useI18n: () => ({t: (key: string) => key})}
})

function visit() {
    const pinia = createPinia()
    createApp({}).use(pinia)
    setActivePinia(pinia)
    return useMessageStore()
}

describe('MessageStore log persistence', () => {
    beforeEach(() => localStorage.clear())
    afterEach(() => localStorage.clear())

    it('writes each message to local storage, without the action callback, and reads it back on the next visit', async () => {
        const store = visit()
        store.addMessage(MessageType.WARNING, {title: 'T', text: 'x'}, 3000, {id: 7}, {label: 'Undo', callback: () => {}})
        await nextTick()

        const written = JSON.parse(localStorage.getItem('LOCAL_MESSAGES')!)
        expect(written).toHaveLength(1)
        expect(written[0]).toMatchObject({type: 'warning', msg: {title: 'T', text: 'x'}, data: {id: 7}, createdAt: store.messages[0].createdAt})
        expect(written[0].action).toEqual({label: 'Undo'})

        const next = visit()
        expect(next.messages.map(m => [m.type, m.msg.text, m.data])).toEqual([['warning', 'x', {id: 7}]])
        expect(next.snackbarQueue).toHaveLength(0)
    })
})
