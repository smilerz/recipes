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

        <v-text-field :label="$t('Path')" v-model="editingObj.path"></v-text-field>
        <model-select :label="$t('Storage')" model="Storage" v-model="editingObj.storage"></model-select>
        <v-checkbox :label="$t('Enabled')" v-model="editingObj.active"></v-checkbox>

        <p>{{$t('Updated')}}: {{editingObj.updatedAt}}</p>

    </model-editor-base>

</template>

<script setup lang="ts">

import {PropType} from "vue";
import { Sync} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import ModelSelect from "@/components/inputs/ModelSelect.vue";

const props = defineProps({
    item: {type: {} as PropType<Sync>, required: false, default: null},
    itemId: {type: [Number, String], required: false, default: undefined},
    itemDefaults: {type: {} as PropType<Sync>, required: false, default: {} as Sync},
    dialog: {type: Boolean, default: false}
})

const emit = defineEmits(['create', 'save', 'delete', 'close', 'changedState'])
const {initialize, deleteObject, saveObject, isUpdate, editingObjName, loading, editingObj, editingObjChanged, modelClass} = useModelEditorFunctions<Sync>('Sync', emit)
initialize(props)

// object specific data (for selects/display)

</script>

<style scoped>

</style>