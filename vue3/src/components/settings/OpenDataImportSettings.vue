<template>
    <settings-section-header :title="$t('Open_Data_Import')"></settings-section-header>

    <v-alert v-if="permissionDenied" data-test="open-data-permission-denied" type="warning" variant="tonal" class="mt-4">
        {{ $t('OpenDataImportPermissionDenied') }}
    </v-alert>

    <template v-else>
        <p class="text-title-medium">{{ $t('Data_Import_Info') }} <a href="https://github.com/TandoorRecipes/open-tandoor-data" target="_blank" rel="noreferrer nofollow">{{ $t('Learn_More') }}</a></p>

        <v-select :items="metadata.versions" :label="$t('Language')" class="mt-4" v-model="requestData.selectedVersion" :loading="loading"></v-select>

        <v-row v-if="requestData.selectedVersion">
        <v-col>
            <v-checkbox :label="$t('Update_Existing_Data')" v-model="requestData.updateExisting" hide-details></v-checkbox>
            <v-checkbox :label="$t('Use_Metric')" v-model="requestData.useMetric" hide-details></v-checkbox>

            <v-table>
                <thead>
                <tr>
                    <th>{{ $t('Import') }}</th>
                    <th>{{ $t('Datatype') }}</th>
                    <th>{{ $t('Number of Objects') }}</th>
                    <th>{{ $t('Imported') }}</th>
                </tr>
                </thead>
                <tbody>
                <tr v-for="d in (metadata.datatypes as OpenDataType[])">
                    <td>
                        <v-checkbox hide-details density="compact" :loading="loading" v-model="importDatatype[d]"></v-checkbox>
                    </td>
                    <td>{{ $t(d.charAt(0).toUpperCase() + d.slice(1)) }}</td>
                    <td>{{ (metadata as any)[requestData.selectedVersion!][d] }}</td>
                    <td>
                        <template v-if="responseData[d]">
                            <p v-if="(responseData[d]!).totalCreated! > 0" ><v-icon icon="$create"></v-icon> {{ (responseData[d]!).totalCreated }} {{ $t('Created') }}</p>
                            <p v-if="(responseData[d]!).totalUpdated! > 0"><v-icon icon="$edit"></v-icon> {{ (responseData[d]!).totalUpdated }} {{ $t('Updated') }}</p>
                            <p v-if="(responseData[d]!).totalUntouched! > 0"><i class="fas fa-forward"></i> {{ (responseData[d]!).totalUntouched }} {{ $t('Unchanged') }}</p>
                            <p v-if="(responseData[d]!).totalErrored! > 0"><i class="fas fa-exclamation-circle"></i> {{ (responseData[d]!).totalErrored }} {{ $t('Error') }}</p>
                        </template>
                    </td>
                </tr>
                </tbody>
            </v-table>
        </v-col>
    </v-row>
    </template>

    <dialog-actions v-if="!permissionDenied && requestData.selectedVersion" class="mt-4" tone="background">
        <v-btn color="success" @click="importOpenData()" :loading="loading">{{ $t('Import') }}</v-btn>
    </dialog-actions>
</template>

<script setup lang="ts">
import SettingsSectionHeader from '@/components/settings/SettingsSectionHeader.vue'
import DialogActions from '@/components/dialogs/DialogActions.vue'

import {ApiApi, ImportOpenData, ImportOpenDataMetaData, ImportOpenDataResponse} from "@/openapi";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore.ts";
import {onMounted, ref} from "vue";

const messageStore = useMessageStore()

let loading = ref(false)
let permissionDenied = ref(false)
let metadata = ref({} as ImportOpenDataMetaData)
let requestData = ref({useMetric: true, updateExisting: true} as ImportOpenData)
let responseData = ref({} as ImportOpenDataResponse)

type OpenDataType = 'food' | 'unit' | 'category' | 'property' | 'store' | 'conversion'

let importDatatype = ref({
    food: true,
    unit: true,
    category: true,
    property: true,
    store: false,
    conversion: true
})

onMounted(() => {
    loadMetadata()
})

/**
 * perform request to metadata endpoint to load available versions and their statistics
 */
function loadMetadata() {
    let api = new ApiApi()
    loading.value = true
    api.apiImportOpenDataRetrieve().then(r => {
        metadata.value = r

        let locale = document.querySelector('html')!.getAttribute('lang')
        if (locale != null && metadata.value.versions.includes(locale)) {
            requestData.value.selectedVersion = locale
        }

    }).catch(err => {
        if (err.response?.status == 403) {
            permissionDenied.value = true
        } else {
            messageStore.addError(ErrorMessageType.FETCH_ERROR, err)
        }
    }).finally(() => {
        loading.value = false
    })
}

function importOpenData() {
    let api = new ApiApi()
    loading.value = true

    requestData.value.selectedDatatypes = []
    Object.keys(importDatatype.value).forEach((key: string) => {
        if (importDatatype.value[key as OpenDataType]) {
            requestData.value.selectedDatatypes!.push(key)
        }
    })

    api.apiImportOpenDataCreate({importOpenData: requestData.value}).then(r => {
        responseData.value = r
    }).catch(err => {
        messageStore.addError(ErrorMessageType.FETCH_ERROR, err)
    }).finally(() => {
        loading.value = false
    })

}

</script>

<style scoped>

</style>