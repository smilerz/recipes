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

async function createAndJoinHousehold() {
    const api = new ApiApi()
    const userSpace = useUserPreferenceStore().activeUserSpace
    if (userSpace == null) return

    loading.value = true
    try {
        const household = await api.apiHouseholdCreate({household: {name: householdName.value}})
        try {
            await api.apiUserSpaceUpdate({id: userSpace.id!, userSpace: {...userSpace, household}})
        } catch (err) {
            // nobody could join it, so it does not stay behind
            await api.apiHouseholdDestroy({id: household.id!}).catch(() => {})
            throw err
        }
        userSpace.household = household
        useMessageStore().addPreparedMessage(PreparedMessage.CREATE_SUCCESS)
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
        loading.value = false
        return
    }

    await saveSetupCompleted().catch(() => {})
    loading.value = false
}

/** tell the server the setup is done; the store learns it from the answer, so a failed save leaves it undone */
async function saveSetupCompleted() {
    const api = new ApiApi()
    try {
        useUserPreferenceStore().activeSpace = await api.apiSpacePartialUpdate({
            id: useUserPreferenceStore().activeSpace.id!,
            patchedSpace: {...useUserPreferenceStore().activeSpace, householdSetupCompleted: true},
        })
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        throw err
    }
}

async function skipHouseholdSetup() {
    loading.value = true
    try {
        await saveSetupCompleted()
        router.push({name: 'StartPage'})
    } catch {
        // said by saveSetupCompleted
    } finally {
        loading.value = false
    }
}


</script>

<style scoped>


</style>