/**
 * A page says once which columns its content is in; the bars of the page (its head, its footer) read it, so they line up with the content
 * without being told, and a page that says nothing has full-width bars.
 */
import {describe, expect, it} from 'vitest'
import {defineComponent, h} from 'vue'
import {mount} from '@vue/test-utils'
import {injectPageSpan, providePageSpan} from '@/composables/usePageSpan'

const Reader = defineComponent({setup() { const span = injectPageSpan(); return () => h('div', {class: 'reader', 'data-span': JSON.stringify(span ?? null)}) }})

describe('usePageSpan', () => {
    it('gives what a page provides to the bars below it', () => {
        const Page = defineComponent({setup() { providePageSpan({md: 8}); return () => h(Reader) }})

        expect(mount(Page).get('.reader').attributes('data-span')).toBe('{"md":8}')
    })

    it('gives nothing when the page provides nothing', () => {
        expect(mount(Reader).get('.reader').attributes('data-span')).toBe('null')
    })

    it('hands the span back, so the page can use the same one for its own columns', () => {
        let handed: unknown
        const Page = defineComponent({setup() { handed = providePageSpan({md: 8}); return () => h('div') }})
        mount(Page)

        expect(handed).toEqual({md: 8})

        // the very object, on both sides: not a copy the page could drift from
        const span = {lg: 6}
        let injected: unknown
        const Child = defineComponent({setup() { injected = injectPageSpan(); return () => h('div') }})
        mount(defineComponent({setup() { handed = providePageSpan(span); return () => h(Child) }}))

        expect(handed).toBe(span)
        expect(injected).toBe(span)
    })
})
