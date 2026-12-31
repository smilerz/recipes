/**
 * The step instruction editor: toolbar buttons insert a template at the caret. The editor itself (mavon-editor) is stood in for here;
 * what is under test is what the buttons do with it.
 */
import {describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import StepMarkdownEditor from '@/components/inputs/StepMarkdownEditor.vue'

/** a stand-in for mavon-editor: it renders the toolbar slot and exposes the textarea, if there is one */
function fakeEditor(textarea?: Record<string, any> | null) {
    return defineComponent({
        props: ['modelValue'],
        setup(_, {slots, expose}) {
            expose({getTextareaDom: () => textarea})
            return () => h('div', slots['left-toolbar-after']?.())
        },
    })
}

function mountEditor(step: Record<string, any>, textarea?: Record<string, any> | null) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {ScalableNumber: 'Scalable number', Ingredients: 'Ingredients'}}, missingWarn: false, fallbackWarn: false})
    return mount(StepMarkdownEditor, {attachTo: document.body, props: {modelValue: step as any}, global: {plugins: [i18n], components: {'mavon-editor': fakeEditor(textarea)}}})
}

describe('StepMarkdownEditor', () => {
    it('inserts the scalable number at the caret, and puts the caret after it', async () => {
        const textarea = {selectionStart: 3, selectionEnd: 3, focus: vi.fn(), addEventListener: vi.fn()}
        const step = {id: 1, instruction: 'abcdef', ingredients: []}
        const w = mountEditor(step, textarea)

        await w.find('button.fa-calculator').trigger('click')
        await flushPromises()

        expect(step.instruction).toBe('abc{{ scale(100) }} def')
        expect(textarea.focus).toHaveBeenCalled()
        expect(textarea.selectionStart).toBe(3 + '{{ scale(100) }} '.length)
        expect(textarea.selectionEnd).toBe(3 + '{{ scale(100) }} '.length)
    })

    it('inserts nothing while the step has no instruction text yet', async () => {
        const step: Record<string, any> = {id: 1, instruction: undefined, ingredients: []}
        const w = mountEditor(step, {selectionStart: 0, selectionEnd: 0, focus: vi.fn(), addEventListener: vi.fn()})

        await w.find('button.fa-calculator').trigger('click')

        expect(step.instruction).toBeUndefined()
    })

    // the editor's textarea can be missing (not mounted yet); the same call is already guarded on mount, but the insert threw
    it('does nothing, and does not throw, when the editor has no textarea to insert into', async () => {
        const step = {id: 1, instruction: 'abcdef', ingredients: []}
        const w = mountEditor(step, undefined)

        await w.find('button.fa-calculator').trigger('click')
        await flushPromises()

        expect(step.instruction).toBe('abcdef')
    })
})

describe('StepMarkdownEditor ingredient templates', () => {
    const textarea = () => ({selectionStart: 3, selectionEnd: 3, focus: vi.fn(), addEventListener: vi.fn()})

    it('lists the ingredients that have a food and inserts the one picked, by its place in the step', async () => {
        const step = {id: 1, instruction: 'abcdef', ingredients: [
            {isHeader: true, food: {name: 'For the syrup'}},
            {food: null},
            {amount: 1, food: {name: 'Lime'}},
        ]}
        const w = mountEditor(step, textarea())

        await flushPromises()
        await w.get('button.fa-code').trigger('click')
        await flushPromises()
        const items = [...document.body.querySelectorAll('.v-list-item')] as HTMLElement[]
        expect(items).toHaveLength(1)
        expect(items[0].textContent).toContain('Lime')

        items[0].click()
        await flushPromises()

        expect(step.instruction).toBe('abc{{ ingredients[2] }}{# Lime #} def')
    })

    it('has no template button when no ingredient has a food', () => {
        const w = mountEditor({id: 1, instruction: '', ingredients: [{isHeader: true, food: {name: 'Header'}}, {food: null}]}, textarea())

        expect(w.find('button.fa-code').exists()).toBe(false)
    })
})
