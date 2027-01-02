/**
 * One owner for Ctrl+S (Cmd+S on a Mac): editors and dialogs stack up in the order they open, and only the one on top gets the key. An editor
 * saves; a dialog gives no `save`, so nothing underneath it is saved behind the user's back. With no editor anywhere the key is the browser's.
 */
import {getCurrentScope, MaybeRefOrGetter, onScopeDispose, toValue, watch} from 'vue'

interface Layer {
    save?: () => void
}

const layers: Layer[] = []

function onKeydown(event: KeyboardEvent) {
    if (event.code !== 'KeyS' || !(event.ctrlKey || event.metaKey)) return
    if (!layers.some(layer => layer.save)) return
    event.preventDefault()
    layers[layers.length - 1]!.save?.()
}

/**
 * @param save what the key does while this is on top; without it the key is only kept from what is underneath
 * @param open whether this is on screen; it goes to the top of the stack each time it becomes true
 */
export function useSaveShortcut(save?: () => void, open: MaybeRefOrGetter<boolean> = true) {
    const layer: Layer = {save}

    function remove() {
        const index = layers.indexOf(layer)
        if (index >= 0) layers.splice(index, 1)
        if (!layers.length) window.removeEventListener('keydown', onKeydown)
    }

    watch(() => toValue(open), isOpen => {
        if (!isOpen) {
            remove()
            return
        }
        // adding the same listener again does nothing
        window.addEventListener('keydown', onKeydown)
        layers.push(layer)
    }, {immediate: true})

    if (getCurrentScope()) onScopeDispose(remove)
}
