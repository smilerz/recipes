<template>
    <dialog-shell v-model="dialog" :dismiss="bookingMode == 'confirm' ? 'none' : undefined" max-width="900" activator="model" icon="fas fa-jar" :title="dialogTitle">
        <v-row v-if="['add','edit'].includes(bookingMode)">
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
            <v-btn v-else color="success" prepend-icon="$save" @click="save">{{ $t('Save') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import DialogShell from '@/components/dialogs/DialogShell.vue'
import {ApiApi} from "@/openapi";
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

const {
    formLoading, editTab, food, inventoryEntry, inventoryLocation, subLocation, code, amount, unit, expires,
    entryOriginalAmount, entryOriginalUnit, amountChanged, commonUnits,
    bookingConfirmEntry, selectedCopyOptions,
    loadCommonUnits, addInventory, editInventory, inventoryEntrySelected, resetForm, copyConfirmEntry,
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
            let api = new ApiApi()
            api.apiInventoryEntryRetrieve({id: props.inventoryEntryId}).then(r => {
                inventoryEntry.value = r
                inventoryEntrySelected()
            })
        }
    }
})

onMounted(() => {
    bookingMode.value = props.bookingMode

    if (props.inventoryEntryId) {
        const api = new ApiApi()
        api.apiInventoryEntryRetrieve({id: props.inventoryEntryId}).then(r => {
            inventoryEntry.value = r
            inventoryEntrySelected()
        })
    }

    loadCommonUnits()
})

/**
 * save form depending on selected booking mode
 */
function save() {
    if (formLoading.value) return
    if (bookingMode.value == 'add') {
        addInventory()
    } else if (bookingMode.value == 'edit') {
        editInventory()
    }
}


</script>

<style scoped>

</style>