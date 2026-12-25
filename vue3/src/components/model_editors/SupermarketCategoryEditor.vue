<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">

        <v-text-field :label="$t('Name')" v-model="editingObj.name"></v-text-field>
        <v-textarea :label="$t('Description')" v-model="editingObj.description"></v-textarea>
        <v-text-field :label="$t('Open_Data_Slug')" :hint="$t('open_data_help_text')" persistent-hint v-model="editingObj.openDataSlug" disabled></v-text-field>

    </model-editor-base>

</template>

<script setup lang="ts">


import {SupermarketCategory} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import {useI18n} from "vue-i18n";

const props = defineProps(modelEditorProps<SupermarketCategory>())

const emit = defineEmits(modelEditorEmits)
const {initialize, editingObj, editorBase} = useModelEditorFunctions<SupermarketCategory>('SupermarketCategory', emit)
initialize(props)

// object specific data (for selects/display)

</script>

<style scoped>

</style>