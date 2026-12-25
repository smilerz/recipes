<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">
        <v-text-field :label="$t('Name')" v-model="editingObj.name"></v-text-field>
        <v-text-field :label="$t('Household')" :model-value="editingObj.household?.name" readonly disabled data-test="location-household"></v-text-field>
        <v-checkbox :label="$t('Freezer')" v-model="editingObj.isFreezer"></v-checkbox>
    </model-editor-base>

</template>

<script setup lang="ts">

import {watchEffect} from "vue";
import {InventoryLocation} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";

const props = defineProps(modelEditorProps<InventoryLocation>())

const emit = defineEmits(modelEditorEmits)
const {initialize, editingObj, editorBase} = useModelEditorFunctions<InventoryLocation>('InventoryLocation', emit)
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
