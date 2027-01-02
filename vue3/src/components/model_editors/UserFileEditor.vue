<template>
    <model-editor-base v-bind="fileBase" :dialog="dialog">

        <v-text-field :label="$t('Name')" v-model="editingObj.name"></v-text-field>
        <!--                <v-file-input :label="$t('File')" v-model="editingObj.file" @change="uploadFile()"></v-file-input>-->

        <v-row>
            <v-col cols="12" md="6">
                <v-file-upload v-model="file" @update:modelValue="updateUserFileName"
                               :title="$t('DragToUpload')"
                               :browse-text="$t('Select_File')"
                               :divider-text="$t('or')"
                ></v-file-upload>
            </v-col>
            <v-col cols="12" md="6">
                <v-label> {{ $t('Preview') }}</v-label>
                <v-img max-height="25vh" rounded :src="editingObj.preview" :alt="editingObj.name"></v-img>
                <v-btn :href="editingObj.fileDownload" target="_blank" color="primary" class="float-right" prepend-icon="fa-solid fa-file-arrow-down"
                       v-if="editingObj.fileDownload != undefined">
                    {{ $t('Download') }}
                </v-btn>
            </v-col>
        </v-row>

        <v-alert class="mt-2" v-if="!loading && !fileApiLoading && Object.keys(editingObj).length > 0 && Number(editingObj.fileSizeKb)">
            <p v-if="Number(editingObj.fileSizeKb)">{{ $n(editingObj.fileSizeKb / 1000) }} MB <br/></p>
            <p v-if="editingObj.createdBy"> {{ editingObj.createdBy.displayName }}</p>
            <p v-if="editingObj.createdAt"> {{ DateTime.fromJSDate(editingObj.createdAt).toLocaleString(DateTime.DATETIME_SHORT) }}</p>
        </v-alert>

    </model-editor-base>

</template>

<script setup lang="ts">

import {computed, nextTick, shallowRef} from "vue";
import {useApiAction} from "@/composables/useApiAction";
import {UserFile} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import {DateTime} from "luxon";
import {VFileUpload} from 'vuetify/components'
import {useFileApi} from "@/composables/useFileApi";
import {PreparedMessage} from "@/stores/MessageStore";

const props = defineProps(modelEditorProps<UserFile>())

const emit = defineEmits(modelEditorEmits)
const {initialize, loading, editingObj, editorBase, isUpdate, editingObjChanged} = useModelEditorFunctions<UserFile>('UserFile', emit)
const fileBase = computed(() => ({...editorBase.value, loading: loading.value || fileApiLoading.value, onSave: saveFile}))
initialize(props)

// object specific data (for selects/display)

const {fileApiLoading, createOrUpdateUserFile} = useFileApi()
// v-file-upload's v-model type allows File[] for multi-select mode, but this uploader isn't
// configured with :multiple, so it only ever produces a single File.
const file = shallowRef<File | File[] | undefined>(undefined)
const singleFile = computed<File | null>(() => Array.isArray(file.value) ? file.value[0] ?? null : file.value ?? null)

const upload = useApiAction(() => createOrUpdateUserFile(editingObj.value.name, singleFile.value, editingObj.value.id),
    {verb: 'UPDATE', success: PreparedMessage.UPDATE_SUCCESS})

/**
 * save file to database via fileApi composable; a refused upload keeps the unsaved mark
 */
async function saveFile() {
    if (upload.busy) return
    loading.value = true

    const event: ("create" | "save") = isUpdate() ? 'save' : 'create'
    const result = await upload.run()
    if (result.ok) {
        editingObj.value = result.data
        // after the watcher has seen the saved file taken over, which is no edit
        await nextTick()
        editingObjChanged.value = false
        emit(event, result.data)
    }
    loading.value = false
}

/**
 * set name based on file name if name is empty
 */
function updateUserFileName() {
    if (singleFile.value != null && (editingObj.value.name == '' || editingObj.value.name == undefined)) {
        editingObj.value.name = singleFile.value.name
    }
}

</script>

<style scoped>

</style>