import {inject, InjectionKey} from 'vue'

/** What a dialog shell offers the inputs inside it. */
export interface DialogEdits {
    /** the user changed something the shell cannot see as an event (a pick from a dropdown, a day in a calendar, a step of a number) */
    markEdited: () => void
    /** whatever was entered is saved while the dialog stays open */
    markClean: () => void
}

export const DIALOG_EDITS_KEY: InjectionKey<DialogEdits> = Symbol('dialogEdits')

/**
 * How an input tells the dialog around it that the user changed it, so the dialog can ask before it is closed over unsaved input. Typed text
 * needs no call: the shell sees it. Outside a dialog the calls do nothing, so a shared input can call them wherever it is used.
 * Call it for changes the user makes, never for a value that was put there (a prefill, a default).
 */
export function useDialogEdits(): DialogEdits {
    const edits = inject(DIALOG_EDITS_KEY, null)
    return {
        markEdited: () => edits?.markEdited(),
        markClean: () => edits?.markClean(),
    }
}
