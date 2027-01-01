<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">
        <model-select :label="$t('Role')" model="Group" :items="groups" mode="tags" v-model="editingObj.groups"></model-select>
        <model-select model="Household" :label="$t('Household')" v-model="editingObj.household" allow-create></model-select>

        <v-spacer class="mt-10"></v-spacer>
    </model-editor-base>


</template>

<script setup lang="ts">

import {ref} from "vue";
import {Group, UserSpace} from "@/openapi";
import {api} from "@/api/client";

import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";

import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";

const props = defineProps(modelEditorProps<UserSpace>())

const emit = defineEmits(modelEditorEmits)
const {initialize, editingObj, editorBase} = useModelEditorFunctions<UserSpace>('UserSpace', emit)

// object specific data (for selects/display)
const groups = ref([] as Group[])

initialize(props, {
    onAfterSave: () => {
        useUserPreferenceStore().loadUserSpaces()
    },
}, {
    // only fills the role select: the membership is shown without waiting for it
    before: () => {
        api().apiGroupList().then(r => {
            groups.value = r
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        })
    },
})

</script>

<style scoped>

</style>