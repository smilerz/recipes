import {onBeforeUnmount, onMounted, ref} from 'vue'
import {onBeforeRouteLeave, onBeforeRouteUpdate} from 'vue-router'
import {useI18n} from 'vue-i18n'

/** what the confirm dialog is given to ask whether input that was not saved may be thrown away */
export function discardChangesQuestion(t: (key: string) => string) {
    return {title: t('Confirm'), message: t('WarnPageLeave'), confirmLabel: t('Confirm'), confirmColor: 'warning'}
}

/**
 * Asks before input that was not saved is thrown away: on leaving the page, on moving to another item of the same page, and on closing the
 * tab. The host renders `<action-confirm-dialog ref="confirmDialog">`. `confirmLeave` asks the same question for any other way out.
 */
export function useLeaveGuard(isDirty: () => boolean) {
    const {t} = useI18n()
    const confirmDialog = ref<{ open: (options: Record<string, unknown>) => Promise<unknown> } | null>(null)

    async function confirmLeave(): Promise<boolean> {
        if (!isDirty()) return true
        return !!(await confirmDialog.value?.open(discardChangesQuestion(t)))
    }

    onBeforeRouteLeave(() => confirmLeave())
    // only a change of address is leaving: filters and tabs kept in the query are not
    onBeforeRouteUpdate((to, from) => to.path === from.path ? true : confirmLeave())

    function warnBeforeUnload(event: BeforeUnloadEvent) {
        if (isDirty()) event.preventDefault()
    }

    onMounted(() => window.addEventListener('beforeunload', warnBeforeUnload))
    onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeUnload))

    return {confirmDialog, confirmLeave}
}
