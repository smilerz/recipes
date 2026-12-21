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
        <v-text-field :label="$t('Name')" v-model="editingObj.name"></v-text-field>
        <v-text-field :label="$t('Household')" :model-value="editingObj.household?.name" readonly disabled data-test="location-household"></v-text-field>
        <v-checkbox :label="$t('Freezer')" v-model="editingObj.isFreezer"></v-checkbox>
    </model-editor-base>

</template>

<script setup lang="ts">

import {PropType, watchEffect} from "vue";
import {InventoryLocation} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";

const props = defineProps({
    item: {type: {} as PropType<InventoryLocation>, required: false, default: null},
    itemId: {type: [Number, String], required: false, default: undefined},
    itemDefaults: {type: {} as PropType<InventoryLocation>, required: false, default: {} as InventoryLocation},
    dialog: {type: Boolean, default: false}
})

const emit = defineEmits(['create', 'save', 'delete', 'close', 'changedState'])
const {initialize, deleteObject, saveObject, isUpdate, editingObjName, loading, editingObj, editingObjChanged, modelClass} = useModelEditorFunctions<InventoryLocation>('InventoryLocation', emit)
initialize(props)

// the server accepts a location only in the household of the user making the request, so a new one is placed there
watchEffect(() => {
    const household = useUserPreferenceStore().activeUserSpace?.household
    if (!editingObj.value.household && household) {
        editingObj.value.household = household
    }
})

</script>

<style scoped>

</style>
