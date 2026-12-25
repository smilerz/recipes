<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">
        <v-number-input :label="$t('Amount')" :step="10" v-model="editingObj.propertyAmount" control-variant="stacked" :precision="2">
            <template #append-inner v-if="editingObj.propertyType">
                <v-chip class="me-4">{{ editingObj.propertyType.unit }}</v-chip>
            </template>
        </v-number-input>
        <model-select :label="$t('Property')" v-model="editingObj.propertyType" model="PropertyType"></model-select>
    </model-editor-base>

</template>

<script setup lang="ts">


import {Property} from "@/openapi";

import ModelSelect from "@/components/inputs/ModelSelect.vue";

import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";

const props = defineProps(modelEditorProps<Property>())

const emit = defineEmits(modelEditorEmits)
const {initialize, editingObj, editorBase} = useModelEditorFunctions<Property>('Property', emit)
initialize(props)

// object specific data (for selects/display)

</script>

<style scoped>

</style>