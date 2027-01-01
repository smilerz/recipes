<template>
    <dialog-shell v-model="dialog" :dirty="false" max-width="900" :title="$t('Search')" icon="$search">
        <v-text-field v-model="query" :loading="loading" :label="$t('Search')" @keydown.enter="fdcSearch()">
            <template #append>
                <v-btn :aria-label="$t('Search')" :title="$t('Search')" icon="$search" color="primary" @click="fdcSearch()"></v-btn>
            </template>
        </v-text-field>
        <v-select multiple v-model="fdcDataTypeSelection" :items="fdcDataTypeOptions" chips></v-select>

        <v-list>
            <v-list-item v-for="f in fdcQueryResults?.foods" :title="f.description" @click="dialog = false; emit('selected', f.fdcId)">
                <v-list-item-subtitle>{{f.dataType}} <v-chip size="small">{{f.fdcId}}</v-chip></v-list-item-subtitle>
            </v-list-item>
        </v-list>
    </dialog-shell>
</template>

<script setup lang="ts">

import DialogShell from '@/components/dialogs/DialogShell.vue'
import {ref} from "vue";
import {FdcQuery} from "@/openapi";
import {api} from "@/api/client";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";

const emit = defineEmits(['selected'])

const dialog = defineModel<boolean>({default: false})
const loading = ref(false)

const query = ref("")
const fdcQueryResults = ref<undefined | FdcQuery>(undefined)

const fdcDataTypeOptions = ref(['Branded','Foundation','Survey (FNDDS)','SR Legacy'])
const fdcDataTypeSelection = ref(['Foundation','Survey (FNDDS)','SR Legacy'])

/**
 * perform search in fdc database
 */
function fdcSearch() {
    loading.value = true
    api().apiFdcSearchRetrieve({query: query.value, dataType: fdcDataTypeSelection.value }).then(r => {
        fdcQueryResults.value = r
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }).finally(() => {
        loading.value = false
    })
}

</script>

<style scoped>

</style>