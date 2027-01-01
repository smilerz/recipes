<template>
    <dialog-shell v-model="dialog" :dismiss="bookingMode == 'confirm' ? 'none' : undefined" max-width="900" activator="model" icon="fas fa-jar" :title="dialogTitle">
        <!-- a lot that is on its way or could not be read is not an empty form -->
        <request-state v-if="entryUnread" :request="form.entryRead" inline></request-state>
        <v-row v-else-if="['add','edit'].includes(bookingMode)">
            <v-col>
                <v-form>
                    <inventory-entry-form-fields :form="form" :booking-mode="bookingMode"></inventory-entry-form-fields>
                </v-form>
            </v-col>
        </v-row>
        <v-row v-if="['confirm'].includes(bookingMode) && bookingConfirmEntry != null">
            <v-col>
                <inventory-entry-confirm-step :form="form" wrap-in-card></inventory-entry-confirm-step>
            </v-col>
        </v-row>
        <template #actions>
            <template v-if="bookingMode == 'confirm'">
                <v-btn color="warning" prepend-icon="$close" @click="dialog = false; resetForm()">{{ $t('Close') }}</v-btn>
                <v-btn color="success" prepend-icon="$copy" @click="form.copyConfirmEntry">{{ $t('Copy') }}</v-btn>
            </template>
            <v-btn v-else color="success" prepend-icon="$save" :disabled="entryUnread" @click="save">{{ $t('Save') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import DialogShell from '@/components/dialogs/DialogShell.vue'
import RequestState from '@/components/common/RequestState.vue'
import InventoryEntryFormFields from "@/components/inputs/InventoryEntryFormFields.vue";
import InventoryEntryConfirmStep from "@/components/inputs/InventoryEntryConfirmStep.vue";
import {useI18n} from "vue-i18n";
import {computed, onMounted, ref, watch} from "vue";
import {useInventoryEntryForm} from "@/composables/useInventoryEntryForm.ts";

const emits = defineEmits(['update'])

const dialog = defineModel<boolean>()
const props = defineProps<{
    bookingMode: string,
    inventoryEntryId?: number,
}>()

const {t} = useI18n()

const bookingMode = ref('add')

const form = useInventoryEntryForm(t, {
    onAdded: () => {
        bookingMode.value = 'confirm'
    },
    onEdited: () => {
        dialog.value = false
    },
    onNoChange: () => {
        dialog.value = false
    },
    onSettled: () => {
        emits('update')
    },
    onCopied: () => {
        bookingMode.value = 'add'
    },
})

// only an edit of a lot waits for one: an Add on a dialog that failed to read a lot before has its form
const entryUnread = computed(() => bookingMode.value === 'edit' && !!props.inventoryEntryId && (form.entryRead.state === 'loading' || form.entryRead.state === 'error'))

const {
    editTab, food, inventoryEntry, inventoryLocation, subLocation, code, amount, unit, expires,
    entryOriginalAmount, entryOriginalUnit, amountChanged, commonUnits,
    bookingConfirmEntry, selectedCopyOptions,
    loadCommonUnits, editInventory, resetForm, copyConfirmEntry, loadEntry,
} = form

const dialogTitle = computed(() => {
    if (bookingMode.value == 'add') {
        return t('Add')
    } else if (bookingMode.value == 'edit') {
        return t('Edit')
    } else if (bookingMode.value == 'confirm') {
        return t('Confirm')
    } else {
        return t('Error')
    }
})

watch(dialog, (newValue, oldValue) => {
    if (!newValue) {
        resetForm()
    } else {
        bookingMode.value = props.bookingMode

        if (props.inventoryEntryId) {
            loadEntry(props.inventoryEntryId)
        }
    }
})

onMounted(() => {
    bookingMode.value = props.bookingMode

    if (props.inventoryEntryId) {
        loadEntry(props.inventoryEntryId)
    }

    loadCommonUnits()
})

/**
 * save form depending on selected booking mode
 */
function save() {
    form.save(bookingMode.value)
}

</script>

<style scoped>

</style>