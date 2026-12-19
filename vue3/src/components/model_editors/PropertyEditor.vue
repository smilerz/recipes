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
        <v-number-input :label="$t('Amount')" :step="10" v-model="editingObj.propertyAmount" control-variant="stacked" :precision="2">
            <template #append-inner v-if="editingObj.propertyType">
                <v-chip class="me-4">{{ editingObj.propertyType.unit }}</v-chip>
            </template>
        </v-number-input>
        <model-select :label="$t('Property')" v-model="editingObj.propertyType" model="PropertyType"></model-select>
    </model-editor-base>

</template>

<script setup lang="ts">

import {PropType} from "vue";
import {Property} from "@/openapi";

import ModelSelect from "@/components/inputs/ModelSelect.vue";

import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";

const props = defineProps({
    item: {type: {} as PropType<Property>, required: false, default: null},
    itemId: {type: [Number, String], required: false, default: undefined},
    itemDefaults: {type: {} as PropType<Property>, required: false, default: {} as Property},
    dialog: {type: Boolean, default: false}
})

const emit = defineEmits(['create', 'save', 'delete', 'close', 'changedState'])
const {initialize, deleteObject, saveObject, isUpdate, editingObjName, loading, editingObj, editingObjChanged, modelClass} = useModelEditorFunctions<Property>('Property', emit)
initialize(props)

// object specific data (for selects/display)

</script>

<style scoped>

</style>