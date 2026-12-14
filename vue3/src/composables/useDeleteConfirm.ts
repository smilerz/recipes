import {ref} from 'vue'
import {useI18n} from 'vue-i18n'
import ActionConfirmDialog from '@/components/dialogs/ActionConfirmDialog.vue'

/**
 * Asks "delete this?" through the app's one confirmation dialog. The host puts `<action-confirm-dialog ref="confirmDialog">` in its
 * template and awaits `askDelete(kind, name, note)`, which says whether the user confirmed. `note` says what else goes with it.
 */
export function useDeleteConfirm() {
    const {t} = useI18n()
    const confirmDialog = ref<InstanceType<typeof ActionConfirmDialog> | null>(null)

    async function askDelete(modelName: string, objectName = '', note = ''): Promise<boolean> {
        const confirmed = await confirmDialog.value?.open({
            title: t('Delete'),
            message: note ? `${t('DeleteConfirmQuestion')} ${note}` : t('DeleteConfirmQuestion'),
            entries: [objectName ? {text: objectName, subtext: modelName} : {text: modelName}],
            confirmLabel: t('Delete'),
            confirmColor: 'error',
            confirmIcon: '$delete',
        })
        return !!confirmed
    }

    return {confirmDialog, askDelete}
}
