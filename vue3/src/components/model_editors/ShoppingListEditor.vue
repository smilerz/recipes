<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">
        <v-text-field :label="$t('Name')" v-model="editingObj.name"></v-text-field>
        <v-textarea :label="$t('Description')" v-model="editingObj.description" :rows="2" auto-grow></v-textarea>
        <v-color-picker :label="$t('Color')" v-model="editingObj.color" mode="hex" :modes="['hex']" show-swatches
                        :swatches="[['#ddbf86'],['#b98766'],['#b55e4f'],['#82aa8b'],['#385f84']]"></v-color-picker>
    </model-editor-base>

</template>

<script setup lang="ts">


import {ShoppingList, ShoppingListEntry} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import ModelSelect from "@/components/inputs/ModelSelect.vue";

const props = defineProps(modelEditorProps<ShoppingList>())

const emit = defineEmits(modelEditorEmits)
const {initialize, editingObj, editorBase} = useModelEditorFunctions<ShoppingList>('ShoppingList', emit)
initialize(props)

// object specific data (for selects/display)

</script>

<style scoped>

</style>