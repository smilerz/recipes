<template>
    <dialog-actions class="mt-4" tone="background">
        <v-btn color="success" prepend-icon="$save" :disabled="!props.dirty" :loading="props.saving" @click="emit('save')">{{ $t('Save') }}</v-btn>
    </dialog-actions>
    <action-confirm-dialog ref="confirmDialog"></action-confirm-dialog>
</template>

<script setup lang="ts">
import DialogActions from '@/components/dialogs/DialogActions.vue'
import ActionConfirmDialog from '@/components/dialogs/ActionConfirmDialog.vue'
import {useLeaveGuard} from '@/composables/useLeaveGuard'

/**
 * The Save of a settings section. It can be pressed once something changed (`dirty`, which the section works out), and asks before the page is left, or the tab closed, with changes that were not saved. The section does the saving (`save`).
 */
const props = defineProps({
    dirty: {type: Boolean, default: false},
    saving: {type: Boolean, default: false},
})

const emit = defineEmits<{ save: [] }>()

const {confirmDialog} = useLeaveGuard(() => props.dirty)
</script>
