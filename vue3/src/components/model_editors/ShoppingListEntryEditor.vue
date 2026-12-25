<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">
        <scalable-number-input v-model="editingObj.amount"></scalable-number-input>
        <model-select model="Unit" allow-create v-model="editingObj.unit"></model-select>
        <model-select model="Food" allow-create v-model="editingObj.food"></model-select>
    </model-editor-base>

</template>

<script setup lang="ts">


import {ShoppingListEntry} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import ScalableNumberInput from "@/components/inputs/ScalableNumberInput.vue";

const props = defineProps(modelEditorProps<ShoppingListEntry>())

const emit = defineEmits(modelEditorEmits)
const {initialize, editingObj, editorBase} = useModelEditorFunctions<ShoppingListEntry>('ShoppingListEntry', emit)
initialize(props)

// object specific data (for selects/display)

</script>

<style scoped>

</style>