import {afterEach, describe, expect, it} from 'vitest'
import {mount, type VueWrapper} from '@vue/test-utils'
import {ref} from 'vue'
import DateInput from '@/components/inputs/DateInput.vue'

// Typing an ISO date (2026-12-20) into the Expires field of a pantry lot became 12/26/2012.
let mounted: VueWrapper | undefined
afterEach(() => mounted?.unmount())

function mountField(initial: Date | null = null) {
    const value = ref<any>(initial)
    mounted = mount({
        components: {DateInput},
        setup: () => ({value}),
        template: '<date-input label="Expires" v-model="value" />',
    }, {attachTo: document.body})
    return {value, input: mounted.find('input')}
}

// keystroke by keystroke, the way the segmented date mask receives them in a browser (a cancelled beforeinput inserts nothing)
function type(input: ReturnType<VueWrapper['find']>, text: string) {
    const el = input.element as HTMLInputElement
    el.focus()
    for (const char of text) {
        const at = el.selectionStart ?? el.value.length
        const allowed = el.dispatchEvent(new InputEvent('beforeinput', {data: char, inputType: 'insertText', bubbles: true, cancelable: true}))
        if (!allowed) continue
        el.value = el.value.slice(0, at) + char + el.value.slice(el.selectionEnd ?? at)
        el.setSelectionRange(at + 1, at + 1)
        el.dispatchEvent(new InputEvent('input', {data: char, inputType: 'insertText', bubbles: true}))
    }
}

const ymd = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()]
const settle = () => new Promise(r => setTimeout(r, 50))

describe('Expires date field of a pantry lot', () => {
    it('typing the ISO date 2026-12-20 sets 20 December 2026, not another day', async () => {
        const {value, input} = mountField()
        type(input, '2026-12-20')
        await settle()
        expect(value.value).toBeInstanceOf(Date)
        expect(ymd(value.value)).toEqual([2026, 12, 20])
    })

    it('typing in the locale order (12/20/2026) still works', async () => {
        const {value, input} = mountField()
        type(input, '12/20/2026')
        await input.trigger('blur')
        await settle()
        expect(ymd(value.value)).toEqual([2026, 12, 20])
    })

    it('pasting an ISO date sets that day', async () => {
        const {value, input} = mountField()
        const paste = new Event('paste', {bubbles: true, cancelable: true}) as any
        paste.clipboardData = {getData: () => '2027-03-04'}
        input.element.dispatchEvent(paste)
        await settle()
        expect(ymd(value.value)).toEqual([2027, 3, 4])
        expect(paste.defaultPrevented).toBe(true)
    })

    it('an ISO date that is not a real day sets nothing', async () => {
        const {value, input} = mountField()
        type(input, '2026-02-30')
        await input.trigger('blur')
        await settle()
        expect(value.value).toBeNull()
    })

    it('leaving a half-typed ISO date keeps the date that was there', async () => {
        const {value, input} = mountField(new Date(2026, 0, 15))
        ;(input.element as HTMLInputElement).select()
        type(input, '2026-1')
        await input.trigger('blur')
        await settle()
        expect(ymd(value.value)).toEqual([2026, 1, 15])
        expect((mounted!.find('input').element as HTMLInputElement).value).not.toContain('2026-1')
    })
})
