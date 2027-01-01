/**
 * Regression coverage (written after the dialog moved onto DialogShell, not test-first):
 * the message list (filter, search, table, Delete all, Close) and the detail dialog of one message.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h, nextTick} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'

// the real store needs i18n in its setup; a reactive stand-in with the same messages / addMessage / deleteAllMessages is enough
const fakeStore = vi.hoisted(() => ({current: null as any}))
vi.mock('@/stores/MessageStore', async (importOriginal) => {
    const original = await importOriginal<any>()
    const {reactive} = await import('vue')
    fakeStore.current = reactive({
        messages: [] as any[],
        addMessage(type: any, msg: any, timeout?: number, data?: any) {
            if (typeof msg == 'string') msg = {title: '', text: msg}
            this.messages.push(new original.Message(type, msg, timeout, data))
        },
        deleteAllMessages() { this.messages = [] },
    })
    return {...original, useMessageStore: () => fakeStore.current}
})
import {MessageType, useMessageStore} from '@/stores/MessageStore'
import MessageListDialog from '@/components/dialogs/MessageListDialog.vue'

// shows its content only while open, like the real dialog (which teleports it)
const DialogStub = defineComponent({
    inheritAttrs: false,
    props: ['modelValue'],
    emits: ['update:modelValue'],
    setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) },
})

function mountDialog() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const store = useMessageStore()
    store.deleteAllMessages()
    const wrapper = mount(MessageListDialog, {global: {plugins: [i18n], stubs: {VDialog: DialogStub}}})
    return {wrapper, store}
}

const stubs = (w: ReturnType<typeof mountDialog>['wrapper']) => w.findAllComponents(DialogStub)
const buttonWithText = (root: any, text: string) => root.findAll('button').find((b: any) => b.text().trim() === text)
// the "delete this?" dialog comes after the list and the detail dialog
const confirmation = (w: ReturnType<typeof mountDialog>['wrapper']) => stubs(w).at(-1)!

describe('MessageListDialog actions', () => {
    beforeEach(() => { localStorage.clear() })

    async function openWithOne() {
        const {wrapper, store} = mountDialog()
        store.addMessage(MessageType.INFO, 'apples are red')
        await stubs(wrapper)[0].vm.$emit('update:modelValue', true)
        await flushPromises()
        return {wrapper, store, row: () => stubs(wrapper)[0].get('tbody tr td:last-child')}
    }

    it('keeps the messages when Delete all is cancelled', async () => {
        const {wrapper, store} = await openWithOne()

        await buttonWithText(stubs(wrapper)[0], 'Delete_All')!.trigger('click')
        await flushPromises()
        await buttonWithText(confirmation(wrapper), 'Cancel')!.trigger('click')
        await flushPromises()

        expect(store.messages).toHaveLength(1)
    })

    it('has the details and copy actions of a row as named buttons', async () => {
        const {row} = await openWithOne()

        expect(row().findAll('button').map(b => b.attributes('aria-label'))).toEqual(['Details', 'Copy'])
    })

    it('copies the message and says that it did', async () => {
        // jsdom has no clipboard: one that may not be written to sends the copy the old way, through a selected text area
        Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {}})
        let copied = ''
        document.execCommand = vi.fn(() => { copied = document.querySelector<HTMLTextAreaElement>('textarea[readonly]')!.value; return true })
        const {row} = await openWithOne()

        await row().get('button[aria-label="Copy"]').trigger('click')
        await flushPromises()

        expect(JSON.parse(copied)).toMatchObject({type: 'info', msg: {title: '', text: 'apples are red'}})
        expect(document.body.textContent).toContain('Copied')
        delete (document as any).execCommand
        delete (navigator as any).clipboard
        document.body.innerHTML = ''
    })
})

describe('MessageListDialog', () => {
    beforeEach(() => { localStorage.clear() })

    it('lists the stored messages with their type and text, and Delete all empties the list', async () => {
        const {wrapper, store} = mountDialog()
        store.deleteAllMessages()
        store.addMessage(MessageType.ERROR, {title: 'Boom', text: 'it broke'})
        store.addMessage(MessageType.SUCCESS, 'all fine')

        expect(stubs(wrapper)[0].text()).toBe('')
        await stubs(wrapper)[0].vm.$emit('update:modelValue', true)
        await flushPromises()
        const list = stubs(wrapper)[0]

        expect(list.text()).toContain('Messages')
        expect(list.text()).toContain('Filter')
        expect(list.find('input[type="text"]').exists()).toBe(true)
        expect(list.text()).toContain('Boom')
        expect(list.text()).toContain('it broke')
        expect(list.text()).toContain('all fine')

        // the deleting is the store's: what the dialog owes is to ask it, once, and only when pressed
        const deleteAll = vi.spyOn(store, 'deleteAllMessages')
        expect(deleteAll).not.toHaveBeenCalled()
        await buttonWithText(list, 'Delete_All')!.trigger('click')
        await flushPromises()
        // it asks first, and nothing goes until that is answered
        expect(deleteAll).not.toHaveBeenCalled()
        await buttonWithText(confirmation(wrapper), 'Delete')!.trigger('click')
        await flushPromises()
        expect(deleteAll).toHaveBeenCalledTimes(1)
        deleteAll.mockRestore()

        expect(store.messages).toHaveLength(0)
        expect(stubs(wrapper)[0].text()).not.toContain('it broke')
    })

    it('narrows the list to the rows matching the typed search text (the type column)', async () => {
        const {wrapper, store} = mountDialog()
        store.deleteAllMessages()
        store.addMessage(MessageType.INFO, 'apples are red')
        store.addMessage(MessageType.ERROR, 'bananas are yellow')
        await stubs(wrapper)[0].vm.$emit('update:modelValue', true)
        await flushPromises()

        await stubs(wrapper)[0].find('input[type="text"]').setValue('error')
        await flushPromises()

        expect(stubs(wrapper)[0].text()).toContain('bananas are yellow')
        expect(stubs(wrapper)[0].text()).not.toContain('apples are red')
    })

    it('closes from its Close button', async () => {
        const {wrapper} = mountDialog()
        await stubs(wrapper)[0].vm.$emit('update:modelValue', true)
        await flushPromises()

        await buttonWithText(stubs(wrapper)[0], 'Close')!.trigger('click')

        expect(stubs(wrapper)[0].text()).toBe('')
    })

    it('shows the details of one message in a second dialog from the search icon of its row, and closes it again', async () => {
        const {wrapper, store} = mountDialog()
        store.deleteAllMessages()
        store.addMessage(MessageType.WARNING, {title: 'Careful', text: 'line one'}, 0, {code: 42})
        await stubs(wrapper)[0].vm.$emit('update:modelValue', true)
        await flushPromises()
        expect(stubs(wrapper)[1].text()).toBe('')

        await stubs(wrapper)[0].find('tbody tr td:last-child .v-icon').trigger('click')
        await flushPromises()
        const detail = stubs(wrapper)[1]

        expect(detail.text()).toContain('Created')
        expect(detail.text()).toContain('Type')
        expect(detail.text()).toContain('warning')
        expect(detail.text()).toContain('Careful')
        expect(detail.text()).toContain('line one')
        expect(detail.text()).toContain('Information')
        expect(detail.find('pre').text()).toContain('"code": 42')

        await buttonWithText(detail, 'Close')!.trigger('click')
        await nextTick()

        expect(stubs(wrapper)[1].text()).toBe('')
    })

    it('finds a message by the words of its text', async () => {
        const {wrapper, store} = mountDialog()
        store.deleteAllMessages()
        store.addMessage(MessageType.INFO, 'apples are red')
        store.addMessage(MessageType.INFO, {title: 'Fruit', text: 'bananas are yellow'})
        await stubs(wrapper)[0].vm.$emit('update:modelValue', true)
        await flushPromises()

        await stubs(wrapper)[0].find('input[type="text"]').setValue('banana')
        await flushPromises()

        expect(stubs(wrapper)[0].text()).toContain('bananas are yellow')
        expect(stubs(wrapper)[0].text()).not.toContain('apples are red')
    })

    it('finds a message by its title as well', async () => {
        const {wrapper, store} = mountDialog()
        store.deleteAllMessages()
        store.addMessage(MessageType.INFO, 'apples are red')
        store.addMessage(MessageType.INFO, {title: 'Fruit basket', text: 'something else'})
        await stubs(wrapper)[0].vm.$emit('update:modelValue', true)
        await flushPromises()

        await stubs(wrapper)[0].find('input[type="text"]').setValue('basket')
        await flushPromises()

        expect(stubs(wrapper)[0].text()).toContain('something else')
        expect(stubs(wrapper)[0].text()).not.toContain('apples are red')
    })

    it('keeps the message and its information apart in the detail dialog', async () => {
        const {wrapper, store} = mountDialog()
        store.deleteAllMessages()
        store.addMessage(MessageType.INFO, {title: 'Added', text: 'to the shopping list'}, 0, {code: 7})
        await stubs(wrapper)[0].vm.$emit('update:modelValue', true)
        await flushPromises()
        await stubs(wrapper)[0].find('tbody tr td:last-child .v-icon').trigger('click')
        await flushPromises()

        expect(stubs(wrapper)[1].html()).toMatch(/to the shopping list<\/span>\s*<br[^>]*>/)
        // the text is alone in its element, and the data alone in its own, under the Information label
        const detail = stubs(wrapper)[1]
        expect(detail.get('span.text-pre').text()).toBe('to the shopping list')
        expect(JSON.parse(detail.get('pre').text())).toEqual({code: 7})
        expect(detail.get('pre').element.previousElementSibling!.textContent).toBe('Information')
    })
})

describe('MessageListDialog paging', () => {
    beforeEach(() => { localStorage.clear() })

    it('pages with the shared bar, counting what the search leaves, from the first page', async () => {
        const {wrapper, store} = mountDialog()
        for (let i = 1; i <= 23; i++) store.addMessage(MessageType.SUCCESS, `apple ${i}`)
        store.addMessage(MessageType.ERROR, 'banana')
        await stubs(wrapper)[0].vm.$emit('update:modelValue', true)
        await flushPromises()
        const list = stubs(wrapper)[0]
        const range = () => list.get('[data-test="page-range"]').text()

        expect(list.find('.v-data-table-footer').exists()).toBe(false)
        expect(range()).toBe('1-10 / 24')
        await list.get('[data-test="page-next"]').trigger('click')
        expect(range()).toBe('11-20 / 24')

        await list.find('input[type="text"]').setValue('apple')
        await flushPromises()

        expect(range()).toBe('1-10 / 23')
        wrapper.unmount()
    })
})
