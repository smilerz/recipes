<template>
    <div class="d-flex align-center ga-3 mt-4">
        <v-btn color="success" prepend-icon="$save" :disabled="!props.dirty" :loading="props.saving" @click="emit('save')">{{ $t('Save') }}</v-btn>
    </div>
    <action-confirm-dialog ref="confirmDialog"></action-confirm-dialog>
</template>

<script setup lang="ts">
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
