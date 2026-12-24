/**
 * Selecting text must not press what the selection ends on: a drag that ends over a button, or a double-click that selects a word
 * of a clickable row, is a text selection, not a click.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {installSelectionClickGuard} from '@/utils/selection_click_guard'

describe('selection click guard', () => {
    let uninstall: () => void
    let pressed: ReturnType<typeof vi.fn>

    beforeEach(() => {
        document.body.innerHTML = '<p id="text">Some words to select</p><button id="go">Go</button><input id="field" value="typed">'
        pressed = vi.fn()
        document.getElementById('go')!.addEventListener('click', pressed)
        uninstall = installSelectionClickGuard(document)
    })
    afterEach(() => {
        uninstall()
        window.getSelection()?.removeAllRanges()
    })

    function select(id: string) {
        const range = document.createRange()
        range.selectNodeContents(document.getElementById(id)!)
        const selection = window.getSelection()!
        selection.removeAllRanges()
        selection.addRange(range)
    }
    const press = (id: string) => document.getElementById(id)!.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true}))
    const down = (id: string) => document.getElementById(id)!.dispatchEvent(new Event('pointerdown', {bubbles: true}))

    it('lets a plain click through', () => {
        down('go')
        press('go')

        expect(pressed).toHaveBeenCalledTimes(1)
    })

    it('ignores the click that ends a drag-selection of text', () => {
        down('text')
        select('text')
        press('go')

        expect(pressed).not.toHaveBeenCalled()
    })

    it('lets a click through when the press changed no selection, though some text is still selected', () => {
        select('text')
        down('go')
        press('go')

        expect(pressed).toHaveBeenCalledTimes(1)
    })

    it('does not guard clicks in a text field', () => {
        const field = document.getElementById('field') as HTMLInputElement
        const onField = vi.fn()
        field.addEventListener('click', onField)
        down('field')
        select('text')
        press('field')

        expect(onField).toHaveBeenCalledTimes(1)
    })

    it('never guards a click that no press led to (Enter or Space on a button)', () => {
        select('text')
        press('go')

        expect(pressed).toHaveBeenCalledTimes(1)
    })

    it('stops guarding once uninstalled', () => {
        uninstall()
        down('text')
        select('text')
        press('go')

        expect(pressed).toHaveBeenCalledTimes(1)
    })
})
