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

        <template #toolbar>
            <editor-tabs v-model="tab" :loading="loading">
                <v-tab value="keyword">{{ $t('Keyword') }}</v-tab>
                <v-tab value="hierarchy">{{ $t('Hierarchy') }}</v-tab>
            </editor-tabs>
        </template>

        <template #body>
            <v-card-text>
                <v-tabs-window v-model="tab">
                    <v-tabs-window-item value="keyword">
                        <v-form :disabled="loading">

                            <v-text-field :label="$t('Name')" v-model="editingObj.name"></v-text-field>
                            <v-textarea :label="$t('Description')" v-model="editingObj.description"></v-textarea>

                        </v-form>
                    </v-tabs-window-item>
                    <v-tabs-window-item value="hierarchy">
                        <hierarchy-editor v-model="editingObj" :model="modelClass.model.name"></hierarchy-editor>
                    </v-tabs-window-item>
                </v-tabs-window>
            </v-card-text>
        </template>
    </model-editor-base>

</template>

<script setup lang="ts">

import {PropType, ref} from "vue";
import {Keyword} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import EditorTabs from "@/components/common/EditorTabs.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import HierarchyEditor from "@/components/inputs/HierarchyEditor.vue";

const props = defineProps({
    item: {type: {} as PropType<Keyword>, required: false, default: null},
    itemId: {type: [Number, String], required: false, default: undefined},
    itemDefaults: {type: {} as PropType<Keyword>, required: false, default: {} as Keyword},
    dialog: {type: Boolean, default: false}
})

const emit = defineEmits(['create', 'save', 'delete', 'close', 'changedState'])
const {initialize, deleteObject, saveObject, isUpdate, editingObjName, loading, editingObj, editingObjChanged, modelClass} = useModelEditorFunctions<Keyword>('Keyword', emit)
initialize(props)

const tab = ref("keyword")

// object specific data (for selects/display)

</script>

<style scoped>

</style>