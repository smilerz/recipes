/**
 * useUnsavedInput: a dialog is dirty when its fields differ from what they were once it had opened and settled, not from what is typed in
 * them at all (a default is not input), and it is clean again after being closed.
 */
import {describe, expect, it} from 'vitest'
import {nextTick, ref} from 'vue'
import {useUnsavedInput} from '@/composables/useUnsavedInput'

// the dialog's own setup runs in the tick after it opens, the starting point is taken after that
const settle = async () => { await nextTick(); await nextTick() }

async function setup() {
    const open = ref(false)
    const name = ref('Soup')
    const servings = ref(4)
    const {dirty, markClean} = useUnsavedInput(open, () => ({name: name.value, servings: servings.value}))
    return {open, name, servings, dirty, markClean}
}

describe('useUnsavedInput', () => {
    it('is clean while closed and right after opening, defaults included', async () => {
        const d = await setup()
        expect(d.dirty.value).toBe(false)
        d.open.value = true
        await settle()
        expect(d.dirty.value).toBe(false)
    })

    it('is dirty once a field differs from how it opened, and clean again when put back', async () => {
        const d = await setup()
        d.open.value = true
        await settle()
        d.name.value = 'Stew'
        expect(d.dirty.value).toBe(true)
        d.name.value = 'Soup'
        expect(d.dirty.value).toBe(false)
    })

    it('takes fields that were filled in after it opened (loaded rows) as the starting point once told so', async () => {
        const d = await setup()
        d.open.value = true
        await settle()
        d.servings.value = 6
        expect(d.dirty.value).toBe(true)
        d.markClean()
        expect(d.dirty.value).toBe(false)
    })

    it('starts again from a clean state on the next opening', async () => {
        const d = await setup()
        d.open.value = true
        await settle()
        d.name.value = 'Stew'
        d.open.value = false
        await settle()
        d.name.value = 'Soup'
        d.open.value = true
        await settle()
        expect(d.dirty.value).toBe(false)
    })

    it('is not made dirty by marking a closed dialog clean and then changing a field', async () => {
        const d = await setup()
        d.markClean()
        d.name.value = 'Stew'
        expect(d.dirty.value).toBe(false)
    })
})
