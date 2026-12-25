<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">
        <v-row>
            <v-col cols="10">
                <v-text-field label="Token" v-model="editingObj.token" :title="editingObj.token" class="token-field" disabled></v-text-field>
            </v-col>
            <v-col cols="2">
                <btn-copy :copy-value="editingObj.token" class="me-1"></btn-copy>
            </v-col>
        </v-row>

        <access-token-scope-select v-model="editingObj.scope"></access-token-scope-select>
        <date-input :label="$t('Valid Until')" v-model="editingObj.expires"></date-input>
    </model-editor-base>
</template>

<script setup lang="ts">

import DateInput from '@/components/inputs/DateInput.vue'

import {AccessToken, ApiApi} from "@/openapi";

import {DateTime} from "luxon";
import BtnCopy from "@/components/buttons/BtnCopy.vue";
import AccessTokenScopeSelect from "@/components/inputs/AccessTokenScopeSelect.vue";

import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";

const props = defineProps(modelEditorProps<AccessToken>())

const emit = defineEmits(modelEditorEmits)
const {initialize, editingObj, editorBase} = useModelEditorFunctions<AccessToken>('AccessToken', emit)

initialize(props, {
        newItemFunction: () => {
            editingObj.value.expires = DateTime.now().plus({year: 1}).toJSDate()
            editingObj.value.scope = 'read write'
        },
        itemDefaults: props.itemDefaults
    })

</script>

<style scoped>
.token-field :deep(input) {
    text-overflow: ellipsis;
}
</style>