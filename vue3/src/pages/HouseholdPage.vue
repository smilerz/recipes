<template>
    <page-header :title="$t('Households')" :icon="THousehold.icon" :show-back="false"></page-header>
    <v-container>
        <closable-help-alert class="mb-4" :text="$t('HouseholdHelp')"></closable-help-alert>
        <v-card>
            <v-card-text>
                <v-text-field v-model="householdName" :label="$t('Household')" :disabled="hasHousehold" hide-details></v-text-field>
                <v-row class="mt-2">
                    <database-model-col model="UserSpace" :disabled="!hasHousehold || loading"></database-model-col>
                </v-row>
            </v-card-text>
        </v-card>
    </v-container>

    <dialog-actions page tone="background">
        <v-btn v-if="hasHousehold" color="primary" @click="router.push({name: 'StartPage'})">{{ $t('Done') }}</v-btn>
        <template v-else>
            <v-btn variant="tonal" @click="skipHouseholdSetup()" :loading="loading">{{ $t('Skip') }}</v-btn>
            <v-btn color="success" prepend-icon="$create" :disabled="!householdName.trim()" :loading="loading" @click="createAndJoinHousehold()">{{ $t('CreateAndJoin') }}</v-btn>
        </template>
    </dialog-actions>
</template>

<script setup lang="ts">
import PageHeader from '@/components/common/PageHeader.vue'
import DialogActions from '@/components/dialogs/DialogActions.vue'
import ClosableHelpAlert from '@/components/display/ClosableHelpAlert.vue'


import {ApiApi} from "@/openapi";
import {computed, ref} from "vue";
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore.ts";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";
import {THousehold} from "@/types/Models.ts";
import {useRouter} from "vue-router";
import DatabaseModelCol from "@/components/display/DatabaseModelCol.vue";

const router = useRouter()

const loading = ref(false)
const householdName = ref("")


/** the user is in a household: created just now, or before */
const hasHousehold = computed(() => useUserPreferenceStore().activeUserSpace?.household != null)

function createAndJoinHousehold() {
    let api = new ApiApi()
    let userSpace = useUserPreferenceStore().activeUserSpace

    loading.value = true
    if (userSpace != null) {
        api.apiHouseholdCreate({household: {name: householdName.value}}).then(r => {
            userSpace.household = r

            api.apiUserSpaceUpdate({id: userSpace.id!, userSpace: userSpace}).then(r => {
                useUserPreferenceStore().activeSpace.householdSetupCompleted = true
                useMessageStore().addPreparedMessage(PreparedMessage.CREATE_SUCCESS)


                api.apiSpacePartialUpdate({id: useUserPreferenceStore().activeSpace.id!, patchedSpace: useUserPreferenceStore().activeSpace}).then(r => {
                    useUserPreferenceStore().activeSpace = r
                }).catch(err => {
                    useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
                }).finally(() => {
                    loading.value = false
                })

            }).catch(err => {
                useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
                loading.value = false
            })

        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
            loading.value = false
        })
    }
}

function skipHouseholdSetup() {
    let api = new ApiApi()

    useUserPreferenceStore().activeSpace.householdSetupCompleted = true
    loading.value = true

    api.apiSpacePartialUpdate({id: useUserPreferenceStore().activeSpace.id!, patchedSpace: useUserPreferenceStore().activeSpace}).then(r => {
        useUserPreferenceStore().activeSpace = r
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    }).finally(() => {
        loading.value = false
        router.push({name: 'StartPage'})
    })
}


</script>

<style scoped>


</style>