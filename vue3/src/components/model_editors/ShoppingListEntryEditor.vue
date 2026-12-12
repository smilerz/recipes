<template>
    <model-editor-base
        :loading="loading"
        :dialog="dialog"
        @save="saveObject"
        @delete="deleteObject"
        @close="emit('close'); editingObjChanged = false"
        :is-update="isUpdate()"
        :is-changed="editingObjChanged"
        :model-class="modelClass"
        :object-name="editingObjName()"
        :editing-object="editingObj">
        <scalable-number-input v-model="editingObj.amount"></scalable-number-input>
        <model-select model="Unit" allow-create v-model="editingObj.unit"></model-select>
        <model-select model="Food" allow-create v-model="editingObj.food"></model-select>
    </model-editor-base>

</template>

<script setup lang="ts">

import {PropType} from "vue";
import {ShoppingListEntry} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import ScalableNumberInput from "@/components/inputs/ScalableNumberInput.vue";

const props = defineProps({
    item: {type: {} as PropType<ShoppingListEntry>, required: false, default: null},
    itemId: {type: [Number, String], required: false, default: undefined},
    itemDefaults: {type: {} as PropType<ShoppingListEntry>, required: false, default: {} as ShoppingListEntry},
    dialog: {type: Boolean, default: false}
})

const emit = defineEmits(['create', 'save', 'delete', 'close', 'changedState'])
const {initialize, deleteObject, saveObject, isUpdate, editingObjName, loading, editingObj, editingObjChanged, modelClass} = useModelEditorFunctions<ShoppingListEntry>('ShoppingListEntry', emit)
initialize(props)

// object specific data (for selects/display)

</script>

<style scoped>

</style>