<template>
    <div>
        <div class="text-body-large">{{ item.unit?.name ? `${item.amount} ${item.unit.name}` : item.amount }} {{ item.food.name }}</div>
        <div class="d-flex flex-wrap ga-1 mt-1">
            <v-chip v-if="item.code" data-test="lot-code" size="small" label color="warning" prepend-icon="fa-solid fa-barcode">{{ item.code }}</v-chip>
            <v-chip data-test="lot-location" size="small" label color="info" :prepend-icon="TInventoryLocation.icon">
                {{ item.inventoryLocation.name }}<template v-if="item.subLocation"> · {{ item.subLocation }}</template>
                <v-icon v-if="item.inventoryLocation.isFreezer" icon="fa-solid fa-snowflake" class="ms-1"></v-icon>
            </v-chip>
            <expiry-chip :expires="effectiveExpires(item)" :now="now"></expiry-chip>
            <v-chip v-if="item.openedAt" size="small" label color="warning" :closable="unopenable" :data-test="`opened-chip-${item.id}`"
                    @click:close="emit('unopen')">
                {{ $t('Opened') }} {{ expiryDateLabel(item.openedAt) }}
            </v-chip>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * One inventory lot wherever it is not laid out in table columns: the amount and food, then chips for its code, location, expiry and the day
 * it was opened.
 */
import {PropType} from 'vue'
import ExpiryChip from '@/components/display/ExpiryChip.vue'
import {InventoryEntry} from '@/openapi'
import {TInventoryLocation} from '@/types/Models'
import {effectiveExpires, expiryDateLabel} from '@/utils/pantry_utils'

defineProps({
    item: {type: Object as PropType<InventoryEntry>, required: true},
    now: {type: Date, default: undefined},
    /** the opened day can be taken back from here */
    unopenable: {type: Boolean, default: false},
})

const emit = defineEmits<{ unopen: [] }>()
</script>
