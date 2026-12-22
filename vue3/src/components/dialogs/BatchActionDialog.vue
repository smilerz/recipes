<template>
    <dialog-shell v-model="dialog" :dirty="props.dirty" :title="props.title" :sub-title="props.subTitle" :icon="props.icon" :loading="loading" :dismiss-disabled="loading">
        <slot></slot>

        <template #actions>
            <v-btn :color="props.submitColor" :prepend-icon="props.submitIcon || undefined" :loading="loading" :disabled="props.submitDisabled" @click="run()">
                {{ props.submitLabel || $t('Update') }}
            </v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">
/**
 * The container of a dialog that applies one action to a batch of selected items (batch edit, add to meal plan). The dialog supplies its
 * fields (default slot) and the action (`submit`, which returns a promise); this owns the shell, Cancel and the submit button, and what
 * happens around the action: on success it says so, closes and emits `change`; on failure it says why and stays open so the user can
 * retry, without emitting `change`. Everything else a dialog takes (max-width, activator, ...) is passed through to the dialog.
 */
import {PropType, ref} from 'vue'
import {ErrorMessageType, PreparedMessage, useMessageStore} from '@/stores/MessageStore'
import DialogShell from '@/components/dialogs/DialogShell.vue'

const props = defineProps({
    title: {type: String, default: ''},
    subTitle: {type: String, default: ''},
    icon: {type: String, default: ''},
    submit: {type: Function as PropType<() => Promise<unknown>>, required: true},
    submitLabel: {type: String, default: ''},
    submitColor: {type: String, default: 'info'},
    submitIcon: {type: String, default: ''},
    submitDisabled: {type: Boolean, default: false},
    /** unset, the shell notices the user's edits itself; a dialog that knows better says true or false (see useUnsavedInput) */
    dirty: {type: Boolean, default: undefined},
    successMessage: {type: String as PropType<PreparedMessage>, default: PreparedMessage.UPDATE_SUCCESS},
    errorType: {type: String as PropType<ErrorMessageType>, default: ErrorMessageType.UPDATE_ERROR},
})

const emit = defineEmits(['change'])

const dialog = defineModel<boolean>({default: false})
const loading = ref(false)

async function run() {
    loading.value = true
    try {
        await props.submit()
        useMessageStore().addPreparedMessage(props.successMessage)
        dialog.value = false
        emit('change')
    } catch (err) {
        useMessageStore().addError(props.errorType, err)
    } finally {
        loading.value = false
    }
}
</script>
