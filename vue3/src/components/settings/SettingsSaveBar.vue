<template>
    <div class="d-flex align-center ga-3 mt-4">
        <v-btn color="success" prepend-icon="$save" :disabled="!props.dirty" :loading="props.saving" @click="emit('save')">{{ $t('Save') }}</v-btn>
        <span v-if="props.dirty" class="text-body-medium text-medium-emphasis" data-test="settings-unsaved">{{ $t('unsaved') }}</span>
    </div>
    <action-confirm-dialog ref="confirmDialog"></action-confirm-dialog>
</template>

<script setup lang="ts">
import {onBeforeUnmount, onMounted, ref} from 'vue'
import {onBeforeRouteLeave} from 'vue-router'
import {useI18n} from 'vue-i18n'
import ActionConfirmDialog from '@/components/dialogs/ActionConfirmDialog.vue'

/**
 * The Save of a settings section. It can be pressed once something changed (`dirty`, which the section works out), says there are unsaved
 * changes, and asks before the page is left, or the tab closed, with changes that were not saved. The section does the saving (`save`).
 */
const props = defineProps({
    dirty: {type: Boolean, default: false},
    saving: {type: Boolean, default: false},
})

const emit = defineEmits<{ save: [] }>()

const {t} = useI18n()
const confirmDialog = ref<InstanceType<typeof ActionConfirmDialog> | null>(null)

onBeforeRouteLeave(async () => {
    if (!props.dirty) return true
    return !!(await confirmDialog.value?.open({title: t('Confirm'), message: t('WarnPageLeave'), confirmLabel: t('Confirm'), confirmColor: 'warning'}))
})

function warnBeforeUnload(event: BeforeUnloadEvent) {
    if (props.dirty) event.preventDefault()
}

onMounted(() => window.addEventListener('beforeunload', warnBeforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeUnload))
</script>
