/**
 * The date field tells the dialog around it when the user picks or types a date: choosing a day in the calendar fires no event the page can see.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {VDateInput} from 'vuetify/components'
import DateInput from '@/components/inputs/DateInput.vue'
import {DIALOG_EDITS_KEY} from '@/composables/useDialogEdits'

function mountInDialog(props: Record<string, any> = {}) {
    const markEdited = vi.fn()
    const wrapper = mount(DateInput, {props: {modelValue: new Date(2026, 11, 20), ...props}, global: {provide: {[DIALOG_EDITS_KEY as symbol]: {markEdited, markClean: vi.fn()}}}, attachTo: document.body})
    return {wrapper, markEdited}
}

describe('DateInput and the dialog around it', () => {
    it('reports a date the user picked or typed', async () => {
        const {wrapper, markEdited} = mountInDialog()
        wrapper.findComponent(VDateInput).vm.$emit('update:modelValue', new Date(2026, 11, 25))
        await flushPromises()

        expect(markEdited).toHaveBeenCalledTimes(1)
        wrapper.unmount()
    })

    it('does not report a date the dialog put there', async () => {
        const {wrapper, markEdited} = mountInDialog()
        await wrapper.setProps({modelValue: new Date(2026, 11, 26)})
        await flushPromises()

        expect(markEdited).not.toHaveBeenCalled()
        wrapper.unmount()
    })
})

describe('DateInput typing and pasting an ISO date', () => {
    let wrapper: ReturnType<typeof mountInDialog>['wrapper']
    let field: HTMLInputElement

    function open() {
        wrapper = mountInDialog({modelValue: new Date(2026, 0, 5)}).wrapper
        field = wrapper.get('input').element as HTMLInputElement
    }
    afterEach(() => wrapper.unmount())

    /** one keystroke as a browser does it: the character goes into the field unless the beforeinput event was cancelled */
    function key(data: string | null, inputType = 'insertText') {
        const event = new InputEvent('beforeinput', {data, inputType, bubbles: true, cancelable: true})
        const allowed = field.dispatchEvent(event)
        if (allowed && data) {
            field.value += data
            field.setSelectionRange(field.value.length, field.value.length)
        }
        return allowed
    }
    const type = (text: string) => [...text].map(c => key(c))
    function emptyField() {
        field.value = ''
    }
    const emitted = () => (wrapper.emitted('update:modelValue') ?? []).map(([d]) => {
        const date = d as Date
        return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    })

    it('leaves the four digits of a year to the field and takes over from the dash', () => {
        open()
        emptyField()

        expect(type('2027')).toEqual([true, true, true, true])
        expect(key('-')).toBe(false)
        expect(field.value).toBe('2027-')

        type('03-0')
        expect(field.value).toBe('2027-03-0')
        expect(emitted()).toEqual([])

        type('4')
        expect(emitted()).toEqual([[2027, 3, 4]])
    })

    it.each(['202', '20277', '2027/'])('does not take over at a dash after %s', (typed) => {
        open()
        emptyField()
        type(typed)

        expect(key('-')).toBe(true)
    })

    it('starts counting digits again when the whole text is replaced', () => {
        open()
        emptyField()
        type('12')
        field.setSelectionRange(0, field.value.length)
        // the browser replaces the selection with the typed digit
        field.dispatchEvent(new InputEvent('beforeinput', {data: '2', inputType: 'insertText', bubbles: true, cancelable: true}))
        field.value = '2'
        field.setSelectionRange(1, 1)
        type('027')

        expect(key('-')).toBe(false)
        expect(field.value).toBe('2027-')
    })

    it('drops a character that does not belong at its place', () => {
        open()
        emptyField()
        type('2027-')

        expect(key('x')).toBe(false)
        expect(key('-')).toBe(false)
        expect(field.value).toBe('2027-')
    })

    it('takes characters off with backspace, and hands the field back once all are gone', () => {
        open()
        emptyField()
        type('2027-0')

        expect(key(null, 'deleteContentBackward')).toBe(false)
        expect(field.value).toBe('2027-')
        for (let i = 0; i < 5; i++) key(null, 'deleteContentBackward')
        expect(field.value).toBe('')

        expect(key('1')).toBe(true)
    })

    it('keeps the input events of a typed ISO date from the field', () => {
        open()
        emptyField()
        const heard = vi.fn()
        field.addEventListener('input', heard)
        const input = () => field.dispatchEvent(new Event('input', {bubbles: true}))

        input()
        expect(heard).toHaveBeenCalledTimes(1)
        type('2027-')
        input()
        expect(heard).toHaveBeenCalledTimes(1)
    })

    function paste(text: string) {
        const event = new Event('paste', {bubbles: true, cancelable: true})
        Object.defineProperty(event, 'clipboardData', {value: {getData: (kind: string) => kind === 'text' ? text : ''}})
        return field.dispatchEvent(event)
    }

    it('takes a pasted ISO date', () => {
        open()

        expect(paste(' 2027-11-02 ')).toBe(false)
        expect(emitted()).toEqual([[2027, 11, 2]])
    })

    it.each(['11/02/2027', '2027-02-30', 'soon'])('leaves a paste of %s to the field', (text) => {
        open()

        expect(paste(text)).toBe(true)
        expect(emitted()).toEqual([])
    })

    it('drops an unfinished date when the field is left, showing the date it had', async () => {
        open()
        const shown = field.value
        expect(shown).not.toBe('')
        emptyField()
        type('2027-03')

        field.dispatchEvent(new FocusEvent('focusout', {bubbles: true}))
        await flushPromises()

        field = wrapper.get('input').element as HTMLInputElement
        expect(field.value).toBe(shown)
        expect(emitted()).toEqual([])
        expect(key('1')).toBe(true)
    })

    it('forgets the digits typed before the field was left', () => {
        open()
        emptyField()
        type('2027')
        field.dispatchEvent(new FocusEvent('focusout', {bubbles: true}))

        expect(key('-')).toBe(true)
    })
})
