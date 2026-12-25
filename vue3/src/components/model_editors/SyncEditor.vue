<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">

        <v-text-field :label="$t('Path')" v-model="editingObj.path"></v-text-field>
        <model-select :label="$t('Storage')" model="Storage" v-model="editingObj.storage"></model-select>
        <v-checkbox :label="$t('Enabled')" v-model="editingObj.active"></v-checkbox>

        <p>{{$t('Updated')}}: {{editingObj.updatedAt}}</p>

    </model-editor-base>

</template>

<script setup lang="ts">


import { Sync} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import ModelSelect from "@/components/inputs/ModelSelect.vue";

const props = defineProps(modelEditorProps<Sync>())

const emit = defineEmits(modelEditorEmits)
const {initialize, editingObj, editorBase} = useModelEditorFunctions<Sync>('Sync', emit)
initialize(props)

// object specific data (for selects/display)

</script>

<style scoped>

</style>