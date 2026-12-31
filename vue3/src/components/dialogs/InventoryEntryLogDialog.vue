<template>
    <dialog-shell v-model="dialog" max-width="900" activator="model" icon="fa-solid fa-clock-rotate-left" :title="$t('History')">
        <inventory-entry-log-table :inventoryEntry="props.inventoryEntry"></inventory-entry-log-table>
    </dialog-shell>
</template>

<script setup lang="ts">
import DialogShell from '@/components/dialogs/DialogShell.vue'
import {PropType} from "vue";
import {InventoryEntry} from "@/openapi";

import InventoryEntryLogTable from "@/components/tables/InventoryEntryLogTable.vue";


const props = defineProps({
    inventoryEntry: {type: Object as PropType<InventoryEntry>, required: false},
})

const dialog = defineModel<boolean>()

</script>

<style scoped>

</style>