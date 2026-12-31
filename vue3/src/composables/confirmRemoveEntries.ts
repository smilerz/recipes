import {unref} from 'vue'
import type {ActionConfirmEntry} from '@/components/dialogs/ActionConfirmDialog.vue'
import type {ActionConfirmDialogInstance, TranslateFunc} from '@/composables/modellist/types'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'
import {settleAll} from '@/utils/utils'

/**
 * Ask which of a food's entries to remove, in a confirm dialog with a checkbox each, and delete those. The dialog opens at once and gets its
 * rows when they are loaded (none when that fails). One error message says how many deletes failed.
 * Returns null when not confirmed, otherwise how many entries were selected and how many of those could not be deleted.
 */
export async function confirmRemoveEntries(
    confirmDialog: ActionConfirmDialogInstance,
    t: TranslateFunc,
    options: {
        message: string,
        icon: string,
        load: () => Promise<ActionConfirmEntry[]>,
        destroy: (id: number) => Promise<unknown>,
    },
): Promise<{selected: number, failed: number} | null> {
    const confirmPromise = confirmDialog.open({
        title: t('Confirm'),
        message: options.message,
        loading: true,
        selectable: true,
        confirmLabel: t('Remove'),
        confirmColor: 'warning',
        confirmIcon: options.icon,
    })

    try {
        confirmDialog.setEntries(await options.load())
    } catch {
        confirmDialog.setEntries([])
    }

    if (!await confirmPromise) return null

    // unref handles both raw arrays (template ref auto-unwrap) and ComputedRef
    const ids = unref(confirmDialog.selectedEntryIds)
    const {failed} = await settleAll(ids, options.destroy)
    if (failed > 0) {
        useMessageStore().addError(ErrorMessageType.DELETE_ERROR, new Error(`Failed to remove ${failed} entries`))
    }
    return {selected: ids.length, failed}
}
