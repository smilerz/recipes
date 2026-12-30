// @vitest-environment node
/**
 * addError shows the details of a failed API call: the URL and one line per field the server complained about, with nested
 * fields joined by dots. The result is checked through the message that lands in the store.
 * Regression coverage written after the code, not test-first.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {ResponseError} from '@/openapi'
import {MessageType, useMessageStore} from '@/stores/MessageStore'

vi.mock('vue-i18n', async () => {
    const actual = await vi.importActual<typeof import('vue-i18n')>('vue-i18n')
    return {...actual, useI18n: () => ({t: (key: string) => key})}
})

function failedResponse(body: () => Promise<any>) {
    const response = {url: 'http://tandoor.test/api/food/', status: 400, statusText: 'Bad Request', json: body} as unknown as Response
    return new ResponseError(response, 'Response returned an error code')
}

describe('MessageStore addError with a failed API call', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        useMessageStore().deleteAllMessages()
    })

    it('shows the URL, the status and one line for a field the server complained about', async () => {
        const store = useMessageStore()
        const body = {name: ['This field is required.']}
        store.addError('CUSTOM_ERROR', failedResponse(() => Promise.resolve(body)))

        await vi.waitFor(() => expect(store.messages).toHaveLength(1))
        const message = store.messages[0]
        expect(message.type).toBe(MessageType.ERROR)
        expect(message.msg.title).toBe('CUSTOM_ERROR - Bad Request (400)')
        expect(message.msg.text).toBe('URL: http://tandoor.test/api/food/ \n\nErrors:\n    - name: This field is required.\n')
        expect(message.data).toEqual(body)
    })

    it('joins the names of nested fields with dots', async () => {
        const store = useMessageStore()
        store.addError('CUSTOM_ERROR', failedResponse(() => Promise.resolve({recipe: {steps: ['Not valid.']}})))

        await vi.waitFor(() => expect(store.messages).toHaveLength(1))
        expect(store.messages[0].msg.text).toContain('    - recipe.steps: Not valid.\n')
    })

    it('shows one line for each field and stays longer the more fields there are', async () => {
        const store = useMessageStore()
        store.addError('CUSTOM_ERROR', failedResponse(() => Promise.resolve({name: ['Required.'], amount: ['Too large.']})))

        await vi.waitFor(() => expect(store.messages).toHaveLength(1))
        const message = store.messages[0]
        expect(message.msg.text).toContain('    - name: Required.\n')
        expect(message.msg.text).toContain('    - amount: Too large.\n')
        expect(message.showTimeout).toBe(5000 + 2 * 1500)
    })

    it('shows only the title for a response that is not JSON', async () => {
        const store = useMessageStore()
        const error = failedResponse(() => Promise.reject(new SyntaxError('Unexpected token <')))
        store.addError('CUSTOM_ERROR', error)

        await vi.waitFor(() => expect(store.messages).toHaveLength(1))
        const message = store.messages[0]
        expect(message.msg.title).toBe('CUSTOM_ERROR')
        expect(message.msg.text).toBe('')
        expect(message.showTimeout).toBe(7000)
        expect(message.data).toBe(error)
    })

    it('shows only the title for anything that is not a failed API call', () => {
        const store = useMessageStore()
        store.addError('CUSTOM_ERROR', new Error('boom'))

        expect(store.messages).toHaveLength(1)
        expect(store.messages[0].msg.title).toBe('CUSTOM_ERROR')
        expect(store.messages[0].msg.text).toBe('')
        expect(store.messages[0].showTimeout).toBe(7000)
    })
})

describe('MessageStore log size and error details', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        useMessageStore().deleteAllMessages()
    })

    // the log is kept in localStorage, which has a fixed quota
    it('keeps only the newest 100 messages', () => {
        const store = useMessageStore()
        for (let i = 0; i < 150; i++) store.addMessage(MessageType.INFO, `message ${i}`)

        expect(store.messages).toHaveLength(100)
        expect(store.messages[99].msg.text).toBe('message 149')
    })

    it('names every nested field, also two beside each other', async () => {
        const store = useMessageStore()
        store.addError('CUSTOM_ERROR', failedResponse(() => Promise.resolve({recipe: {name: 'too long', time: 'not a number'}})))

        await vi.waitFor(() => expect(store.messages).toHaveLength(1))
        expect(store.messages[0].msg.text).toContain('    - recipe.name: too long\n')
        expect(store.messages[0].msg.text).toContain('    - recipe.time: not a number\n')
    })

    it('shows the details when a field is null', async () => {
        const store = useMessageStore()
        store.addError('CUSTOM_ERROR', failedResponse(() => Promise.resolve({name: null, detail: 'Nope.'})))

        await vi.waitFor(() => expect(store.messages).toHaveLength(1))
        expect(store.messages[0].msg.text).toContain('    - detail: Nope.\n')
    })

    it('does not keep a message with many fields on screen for minutes', async () => {
        const store = useMessageStore()
        const body = Object.fromEntries(Array.from({length: 100}, (_, i) => [`f${i}`, ['Required.']]))
        store.addError('CUSTOM_ERROR', failedResponse(() => Promise.resolve(body)))

        await vi.waitFor(() => expect(store.messages).toHaveLength(1))
        expect(store.messages[0].showTimeout).toBe(20000)
    })
})
