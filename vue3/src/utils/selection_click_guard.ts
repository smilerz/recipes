// Selecting text is not pressing a control: a drag that ends over a button, or a double-click that selects a word of a clickable row,
// would otherwise end in a click. A click that came with a change of the text selection is a selection, and is dropped before it
// reaches anything. A press that changed nothing passes, even while some text elsewhere is still selected.

function selectedText(doc: Document): string {
    return doc.getSelection()?.toString() ?? ''
}

function isTextField(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]') != null
}

export function installSelectionClickGuard(doc: Document = document): () => void {
    // the selection at the last press; none after the click that press led to, so a click without a press (the keyboard's) is never guarded
    let before: string | null = null

    const onPress = () => { before = selectedText(doc) }
    const onClick = (event: Event) => {
        const atPress = before
        before = null
        if (atPress === null || isTextField(event.target)) return
        const after = selectedText(doc)
        if (after !== '' && after !== atPress) {
            event.stopPropagation()
            event.preventDefault()
        }
    }

    doc.addEventListener('pointerdown', onPress, true)
    doc.addEventListener('click', onClick, true)
    return () => {
        doc.removeEventListener('pointerdown', onPress, true)
        doc.removeEventListener('click', onClick, true)
    }
}
