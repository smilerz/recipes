<template>
    <div class="d-flex align-center flex-wrap ga-2 text-body-medium text-medium-emphasis" data-test="link-token-details">
        <span v-if="props.created" data-test="link-created">{{ $t('LinkCreated', {date: formatDate(props.created)}) }}</span>
        <span v-if="props.expires" data-test="link-expires">{{ $t('ExpiresOn', {date: formatDate(props.expires)}) }}</span>
        <v-spacer></v-spacer>
        <v-btn size="small" variant="tonal" color="edit" prepend-icon="fa-solid fa-arrows-rotate" :disabled="props.loading || !props.created" data-test="link-new" @click="askToReplace">
            {{ $t('RotateToken') }}
        </v-btn>
    </div>
    <action-confirm-dialog ref="confirmDialog"></action-confirm-dialog>
</template>

<script setup lang="ts">
import {ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {DateTime} from 'luxon'
import ActionConfirmDialog from '@/components/dialogs/ActionConfirmDialog.vue'

const props = defineProps<{ created?: Date, expires?: Date, loading?: boolean }>()
const emit = defineEmits<{ (e: 'rotate', graceDays: number): void }>()

const {t} = useI18n()
const confirmDialog = ref<InstanceType<typeof ActionConfirmDialog>>()

/** how long the old link may keep working: 0 stops it at once (after a leak), a few days gives whatever uses it time to switch */
const GRACE_DAYS = [1, 3, 7]
const DEFAULT_GRACE_DAYS = 7

function formatDate(date: Date): string {
    return DateTime.fromJSDate(date).toLocaleString(DateTime.DATE_MED)
}

async function askToReplace() {
    const dialog = confirmDialog.value!
    const answer = dialog.open({
        title: t('RotateToken'),
        icon: 'fa-solid fa-arrows-rotate',
        message: t('RotateTokenMessage'),
        confirmLabel: t('RotateToken'),
        confirmColor: 'edit',
    })
    dialog.setSelectOptions([
        {value: 0, label: t('ReplaceTokenNow')},
        ...GRACE_DAYS.map(days => ({value: days, label: days === 1 ? t('KeepOldTokenOneDay') : t('KeepOldTokenDays', {days})})),
    ])
    dialog.selectedValue = DEFAULT_GRACE_DAYS

    if (await answer) emit('rotate', dialog.selectedValue as number)
}
</script>
