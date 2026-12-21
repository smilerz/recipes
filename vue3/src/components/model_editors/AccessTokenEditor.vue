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
import {PropType} from "vue";
import {AccessToken, ApiApi} from "@/openapi";

import {DateTime} from "luxon";
import BtnCopy from "@/components/buttons/BtnCopy.vue";
import AccessTokenScopeSelect from "@/components/inputs/AccessTokenScopeSelect.vue";

import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";

const props = defineProps({
    item: {type: {} as PropType<AccessToken>, required: false, default: null},
    itemId: {type: [Number, String], required: false, default: undefined},
    itemDefaults: {type: {} as PropType<AccessToken>, required: false, default: {} as AccessToken},
    dialog: {type: Boolean, default: false}
})

const emit = defineEmits(['create', 'save', 'delete', 'close', 'changedState'])
const {initialize, deleteObject, saveObject, isUpdate, editingObjName, loading, editingObj, editingObjChanged, modelClass} = useModelEditorFunctions<AccessToken>('AccessToken', emit)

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