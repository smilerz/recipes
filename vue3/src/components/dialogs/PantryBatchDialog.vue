<template>
    <dialog-shell v-model="dialog"
                  :dirty="dirty"
                  max-width="500"
                  :title="mode === 'location' ? $t('Move') : $t('Expires')"
                  :sub-title="`${$t('Selected')} ${count}`">
        <model-select v-if="mode === 'location'" model="InventoryLocation" v-model="location" hide-details></model-select>
        <v-date-input v-else :label="$t('Expires')" v-model="date" hide-details></v-date-input>

        <template #actions>
            <v-btn v-if="mode === 'expires'" color="error" data-test="batch-clear" @click="emit('confirm', null)">{{ $t('Clear') }}</v-btn>
            <v-btn color="success" variant="elevated" data-test="batch-confirm" :disabled="mode === 'location' ? !location : !date"
                   @click="emit('confirm', (mode === 'location' ? location : date) ?? null)">{{ $t('Save') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import {ref, watch} from "vue";
import {VDateInput} from "vuetify/components";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import DialogShell from "@/components/dialogs/DialogShell.vue";
import {useUnsavedInput} from '@/composables/useUnsavedInput'
import type {InventoryLocation} from "@/openapi";

const dialog = defineModel<boolean>({default: false})

defineProps<{
    mode: 'location' | 'expires',
    count: number,
}>()

const emit = defineEmits<{
    confirm: [value: InventoryLocation | Date | null]
}>()

const location = ref<InventoryLocation | undefined>(undefined)
const date = ref<Date | undefined>(undefined)

const {dirty} = useUnsavedInput(dialog, () => ({location: location.value?.id, date: date.value}))

// a fresh pick every time it opens — never carry the last batch's value into the next
watch(dialog, open => {
    if (open) {
        location.value = undefined
        date.value = undefined
    }
})

</script>
