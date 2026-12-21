<template>
    <dialog-shell v-model="dialog"
                  :dirty="dirty"
                  max-width="500"
                  :title="mode === 'location' ? $t('Move') : $t('Expires')"
>
        <model-select v-if="mode === 'location'" model="InventoryLocation" v-model="location" hide-details></model-select>
        <date-input v-else :label="$t('Expires')" v-model="date" hide-details></date-input>

        <v-virtual-scroll :items="lots" item-key="id" max-height="40vh" class="mt-2">
            <template #default="{item}">
                <v-list-item :key="item.id" :title="item.food.name" :subtitle="lotDetail(item)">
                    <template #prepend>
                        <v-checkbox-btn :model-value="!excluded.includes(item.id!)" :aria-label="item.food.name"
                                        @update:model-value="setIncluded(item, $event)"></v-checkbox-btn>
                    </template>
                </v-list-item>
            </template>
        </v-virtual-scroll>

        <template #actions>
            <v-btn v-if="mode === 'expires'" color="error" data-test="batch-clear" :disabled="noneChosen" @click="emit('confirm', null)">{{ $t('Clear') }}</v-btn>
            <v-btn color="success" variant="elevated" data-test="batch-confirm" :disabled="noneChosen || (mode === 'location' ? !location : !date)"
                   @click="emit('confirm', (mode === 'location' ? location : date) ?? null)">{{ $t('Save') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import {computed, ref, watch} from "vue";
import DateInput from '@/components/inputs/DateInput.vue'
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import DialogShell from "@/components/dialogs/DialogShell.vue";
import {useUnsavedInput} from '@/composables/useUnsavedInput'
import type {InventoryEntry, InventoryLocation} from "@/openapi";
import {lotDetail} from '@/utils/pantry_utils'

const dialog = defineModel<boolean>({default: false})

const props = defineProps<{
    mode: 'location' | 'expires',
    lots: InventoryEntry[],
}>()

/** ids of the lots unticked in the list, to be left alone */
const excluded = defineModel<number[]>('excluded', {default: () => []})
const noneChosen = computed(() => props.lots.length > 0 && props.lots.every(lot => excluded.value.includes(lot.id!)))

function setIncluded(lot: InventoryEntry, included: boolean | null) {
    excluded.value = included ? excluded.value.filter(id => id !== lot.id) : [...excluded.value, lot.id!]
}

const emit = defineEmits<{
    confirm: [value: InventoryLocation | Date | null]
}>()

const location = ref<InventoryLocation | undefined>(undefined)
const date = ref<Date | undefined>(undefined)

const {dirty} = useUnsavedInput(dialog, () => ({location: location.value?.id, date: date.value, excluded: excluded.value}))

// a fresh pick every time it opens — never carry the last batch's value into the next
watch(dialog, open => {
    if (open) {
        location.value = undefined
        date.value = undefined
        excluded.value = []
    }
})

</script>
