import {describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {mount} from '@vue/test-utils'
import {DIALOG_EDITS_KEY, useDialogEdits} from '@/composables/useDialogEdits'

describe('useDialogEdits', () => {
    it('does nothing outside a dialog, so a shared input can call it anywhere', async () => {
        const Probe = defineComponent({setup() {
            const {markEdited, markClean} = useDialogEdits()
            return () => h('button', {onClick: () => { markEdited(); markClean() }})
        }})

        await expect(mount(Probe).get('button').trigger('click')).resolves.not.toThrow()
    })

    it('reports to the dialog around it', async () => {
        const markEdited = vi.fn()
        const markClean = vi.fn()
        const Probe = defineComponent({setup() {
            const edits = useDialogEdits()
            return () => h('button', {onClick: () => { edits.markEdited(); edits.markClean() }})
        }})

        await mount(Probe, {global: {provide: {[DIALOG_EDITS_KEY as symbol]: {markEdited, markClean}}}}).get('button').trigger('click')

        expect(markEdited).toHaveBeenCalledTimes(1)
        expect(markClean).toHaveBeenCalledTimes(1)
    })
})
