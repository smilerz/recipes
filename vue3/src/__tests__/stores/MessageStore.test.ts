// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { useMessageStore, MessageType, ErrorMessageType, PreparedMessage, Message } from '@/stores/MessageStore'

const i18n = createI18n({
    legacy: false,
    locale: 'en',
    messages: { en: {} },
})

vi.mock('vue-i18n', async () => {
    const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
    return {
        ...actual,
        useI18n: () => ({
            t: (key: string) => key,
        }),
    }
})

describe('MessageStore', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
    })

    it('starts with empty messages', () => {
        const store = useMessageStore()
        store.deleteAllMessages()
        expect(store.messages.length).toBe(0)
    })

    describe('addMessage', () => {
        it('adds a message to the store', () => {
            const store = useMessageStore()
            store.deleteAllMessages()

            store.addMessage(MessageType.INFO, 'test message')

            expect(store.messages.length).toBe(1)
            expect(store.messages[0].type).toBe(MessageType.INFO)
            expect(store.messages[0].msg.text).toBe('test message')
        })

        it('adds to snackbar queue when showTimeout > 0', () => {
            const store = useMessageStore()

            store.addMessage(MessageType.SUCCESS, 'visible', 3000)

            expect(store.snackbarQueue.length).toBe(1)
        })

        it('does not add to snackbar queue when showTimeout is 0', () => {
            const store = useMessageStore()

            store.addMessage(MessageType.INFO, 'silent', 0)

            expect(store.snackbarQueue.length).toBe(0)
        })

        it('accepts structured messages', () => {
            const store = useMessageStore()
            store.deleteAllMessages()

            store.addMessage(MessageType.WARNING, { title: 'Warning', text: 'details here' })

            expect(store.messages[0].msg.title).toBe('Warning')
            expect(store.messages[0].msg.text).toBe('details here')
        })

        it('carries an optional action onto the queued message', () => {
            const store = useMessageStore()
            const callback = vi.fn()

            store.addMessage(MessageType.SUCCESS, 'undoable', 3000, {}, { label: 'Undo', callback })

            const queued = store.snackbarQueue.at(-1)!
            expect(queued.action?.label).toBe('Undo')
            queued.action?.callback()
            expect(callback).toHaveBeenCalled()
        })
    })

    describe('addError', () => {
        it('adds an error message with title from error type', () => {
            const store = useMessageStore()
            store.deleteAllMessages()

            store.addError(ErrorMessageType.FETCH_ERROR)

            expect(store.messages.length).toBe(1)
            expect(store.messages[0].type).toBe(MessageType.ERROR)
            expect(store.messages[0].msg).toEqual({title: 'FETCH_ERROR', text: ''})
            expect(store.messages[0].showTimeout).toBe(7000)
        })

        it('accepts string error types', () => {
            const store = useMessageStore()
            store.deleteAllMessages()

            store.addError('CUSTOM_ERROR', { some: 'data' })

            expect(store.messages.length).toBe(1)
            expect(store.messages[0].type).toBe(MessageType.ERROR)
            expect(store.messages[0].msg).toEqual({title: 'CUSTOM_ERROR', text: ''})
            expect(store.messages[0].data).toEqual({some: 'data'})
        })
    })

    describe('addPreparedMessage', () => {
        it('adds UPDATE_SUCCESS message', () => {
            const store = useMessageStore()
            store.deleteAllMessages()

            store.addPreparedMessage(PreparedMessage.UPDATE_SUCCESS)

            expect(store.messages.length).toBe(1)
            expect(store.messages[0].type).toBe(MessageType.SUCCESS)
        })

        it('adds DELETE_SUCCESS message', () => {
            const store = useMessageStore()
            store.deleteAllMessages()

            store.addPreparedMessage(PreparedMessage.DELETE_SUCCESS)

            expect(store.messages.length).toBe(1)
        })

        it('adds NOT_FOUND as warning', () => {
            const store = useMessageStore()
            store.deleteAllMessages()

            store.addPreparedMessage(PreparedMessage.NOT_FOUND)

            expect(store.messages[0].type).toBe(MessageType.WARNING)
        })
    })

    describe('addPreparedMessage RATE_LIMIT', () => {
        it.each([
            ['with the detail the server sent', () => Promise.resolve({detail: 'Try again in 30 seconds.'}), 'RateLimitHelp\nTry again in 30 seconds.'],
            ['without it when the response is not JSON', () => Promise.reject(new SyntaxError('not json')), 'RateLimitHelp'],
        ])('shows a warning %s', async (_name, json, text) => {
            const store = useMessageStore()
            store.deleteAllMessages()
            const error = {response: {json}}

            store.addPreparedMessage(PreparedMessage.RATE_LIMIT, error)

            await vi.waitFor(() => expect(store.messages).toHaveLength(1))
            const message = store.messages[0]
            expect(message.type).toBe(MessageType.WARNING)
            expect(message.msg).toEqual({title: '', text})
            expect(message.showTimeout).toBe(6000)
            expect(message.data).toStrictEqual(error)
        })
    })

    describe('deleteAllMessages', () => {
        it('clears all messages', () => {
            const store = useMessageStore()
            store.addMessage(MessageType.INFO, 'msg1')
            store.addMessage(MessageType.INFO, 'msg2')

            store.deleteAllMessages()

            expect(store.messages.length).toBe(0)
        })
    })

    describe('Message class', () => {
        it('sets createdAt timestamp', () => {
            const msg = new Message(MessageType.INFO, 'test')
            expect(msg.createdAt).toBeGreaterThan(0)
        })

        it('converts string to structured message', () => {
            const msg = new Message(MessageType.INFO, 'hello')
            expect(msg.msg.title).toBe('')
            expect(msg.msg.text).toBe('hello')
        })

        it('keeps what it was given, and toString returns type, time, text and data', () => {
            vi.useFakeTimers({toFake: ['Date']})
            vi.setSystemTime(new Date(Date.UTC(2026, 0, 2, 3, 4, 5)))
            try {
                const action = {label: 'Undo', callback: () => {}}
                const msg = new Message(MessageType.WARNING, {title: 'T', text: 'x'}, 1234, {id: 7}, action)

                expect(msg.showTimeout).toBe(1234)
                expect(msg.action).toBe(action)
                expect(msg.toString()).toEqual({type: 'warning', createdAt: 1767323045, msg: {title: 'T', text: 'x'}, data: {id: 7}})
            } finally {
                vi.useRealTimers()
            }
        })

        it('defaults showTimeout to 0', () => {
            const msg = new Message(MessageType.INFO, 'test')
            expect(msg.showTimeout).toBe(0)
        })
    })
})
