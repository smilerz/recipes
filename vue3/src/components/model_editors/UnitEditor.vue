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
        <v-text-field :label="$t('Plural')" v-model="editingObj.pluralName"></v-text-field>
        <v-textarea :label="$t('Description')" v-model="editingObj.description"></v-textarea>
        <base-unit-select v-model="editingObj.baseUnit"></base-unit-select>
        <v-text-field :label="$t('Open_Data_Slug')" :hint="$t('open_data_help_text')" persistent-hint v-model="editingObj.openDataSlug" disabled></v-text-field>
    </model-editor-base>

</template>

<script setup lang="ts">

import {PropType} from "vue";
import {Unit} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {useI18n} from "vue-i18n";
import BaseUnitSelect from "@/components/inputs/BaseUnitSelect.vue";

const {t} = useI18n()

const props = defineProps({
    item: {type: {} as PropType<Unit>, required: false, default: null},
    itemId: {type: [Number, String], required: false, default: undefined},
    itemDefaults: {type: {} as PropType<Unit>, required: false, default: {} as Unit},
    dialog: {type: Boolean, default: false}
})

const emit = defineEmits(['create', 'save', 'delete', 'close', 'changedState'])
const {initialize, deleteObject, saveObject, isUpdate, editingObjName, loading, editingObj, editingObjChanged, modelClass} = useModelEditorFunctions<Unit>('Unit', emit)
initialize(props)

// object specific data (for selects/display)

</script>

<style scoped>

</style>