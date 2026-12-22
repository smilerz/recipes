/**
 * The date field tells the dialog around it when the user picks or types a date: choosing a day in the calendar fires no event the page can see.
 */
import {describe, expect, it, vi} from 'vitest'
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
