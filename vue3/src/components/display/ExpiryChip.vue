<template>
    <v-chip v-if="expires" label :size="size" :color="expiryColor(expiryStatus(expires, now ?? new Date())) || undefined" data-test="expiry-chip">
        {{ expiryDateLabel(expires) }}
    </v-chip>
</template>

<script setup lang="ts">
/**
 * An expiry date, the same everywhere: the date (without a time zone shift: an expiry is a date, not a moment), red once it has expired, amber
 * when it is soon (within EXPIRING_SOON_DAYS), neutral when it is fine. Shows nothing without a date. Classes go on the chip.
 */
import {expiryColor, expiryDateLabel, expiryStatus} from '@/utils/pantry_utils'

withDefaults(defineProps<{
    expires?: Date | null
    size?: 'x-small' | 'small' | 'default' | 'large'
    /** what "today" is, for a list that already has it (and for tests) */
    now?: Date
}>(), {
    expires: null,
    size: 'small',
    now: undefined,
})
</script>
