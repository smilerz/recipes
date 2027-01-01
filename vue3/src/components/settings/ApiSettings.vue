<template>
    <v-form>
        <settings-section-header :title="$t('API')">
            <template #actions>
                <api-token-help-dialog></api-token-help-dialog>
            </template>
        </settings-section-header>

        <v-row>
            <database-link-col prepend-icon="fa-solid fa-terminal" :href="useDjangoUrls().getDjangoUrl('api')" :lg="6" :title="$t('API_Browser')"></database-link-col>
            <database-link-col prepend-icon="fa-solid fa-laptop-code" :href="useDjangoUrls().getDjangoUrl('/docs/api/')" :lg="6"
                               :title="$t('API_Documentation')"></database-link-col>
        </v-row>

        <v-row>
            <v-col>

                <v-alert color="error" variant="tonal">{{ $t('ApiWarning') }}</v-alert>
            </v-col>
        </v-row>

        <v-row>
            <v-col>
                <v-alert color="warning" variant="tonal">{{ $t('SaveTokenAfterCreation') }}</v-alert>
            </v-col>

        </v-row>

        <v-btn prepend-icon="$create" color="success" class="mt-2">{{ $t('New') }}
            <model-edit-dialog model="AccessToken" @create="loadAccessTokens()" :close-after-create="false"></model-edit-dialog>
        </v-btn>

        <request-state v-if="tokensRead.state === 'error'" :request="tokensRead" :empty="!accessTokenList.length" inline></request-state>

        <v-list class="mt-2" border>
            <v-list-item v-for="at in accessTokenList" :key="at.id" data-test="token-row">
                <v-list-item-title class="font-weight-bold">{{ $t(describeToken(at.scope).nameKey) }}</v-list-item-title>
                <div v-if="describeToken(at.scope).kind === 'api'" class="text-body-medium text-medium-emphasis">{{ scopeNames(at.scope) }}</div>
                <code class="d-block text-body-medium text-break my-1">{{ at.token }}</code>
                <v-chip v-if="isOldLink(at)" color="warning" size="small" data-test="old-link">
                    {{ $t('OldTokenStopsWorking', {date: DateTime.fromJSDate(at.expires).toLocaleString(DateTime.DATE_FULL)}) }}
                </v-chip>
                <link-token-details v-else-if="describeToken(at.scope).replaceable" :created="at.created" :expires="at.expires" @rotate="replaceToken(at, $event)"></link-token-details>
                <div v-else class="text-body-medium text-medium-emphasis">{{ $t('ExpiresOn', {date: DateTime.fromJSDate(at.expires).toLocaleString(DateTime.DATE_FULL)}) }}</div>
                <template #append>
                    <v-chip color="error" class="me-2" v-if="at.expires < DateTime.now().toJSDate()">{{ $t('Expired') }}</v-chip>
                    <v-btn color="info" :aria-label="$t('Edit')" :title="$t('Edit')">
                        <v-icon icon="$edit"></v-icon>
                        <model-edit-dialog model="AccessToken" :item="at" class="mt-2" @delete="loadAccessTokens()"></model-edit-dialog>
                    </v-btn>
                </template>
            </v-list-item>
        </v-list>


    </v-form>
</template>


<script setup lang="ts">
import SettingsSectionHeader from '@/components/settings/SettingsSectionHeader.vue'

import {computed, onMounted} from "vue";
import RequestState from "@/components/common/RequestState.vue";
import {useApiRequest} from "@/composables/useApiRequest";
import {AccessToken} from "@/openapi";
import {api} from "@/api/client";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import {DateTime} from "luxon";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import DatabaseLinkCol from "@/components/display/DatabaseLinkCol.vue";
import {useDjangoUrls} from "@/composables/useDjangoUrls.ts";
import LinkTokenDetails from "@/components/display/LinkTokenDetails.vue";
import {describeToken, scopeNameKey} from "@/utils/access_token_utils";
import ApiTokenHelpDialog from "@/components/dialogs/ApiTokenHelpDialog.vue";
import {useI18n} from "vue-i18n";

const {t} = useI18n()
const tokensRead = useApiRequest(() => api().apiAccessTokenList())
const accessTokenList = computed<AccessToken[]>(() => tokensRead.data ?? [])

onMounted(() => {
    loadAccessTokens()
})

function loadAccessTokens() {
    tokensRead.run()
}

/** the newest token of each kind of link (the calendar feed, the bookmarklet): the one to use */
const newestLinks = computed(() => {
    const newest = new Map<string, AccessToken>()
    for (const at of accessTokenList.value) {
        const {kind, replaceable} = describeToken(at.scope)
        const current = newest.get(kind)
        if (replaceable && (!current || at.created > current.created)) newest.set(kind, at)
    }
    return newest
})

/** a link that a newer one has replaced, still working until its last days are over */
function isOldLink(at: AccessToken): boolean {
    const {kind, replaceable} = describeToken(at.scope)
    return replaceable && newestLinks.value.get(kind)?.id !== at.id && at.expires > new Date()
}

/** a token's scopes by name, as far as the server defines them */
function scopeNames(scope: string | undefined): string {
    return describeToken(scope).scopes.map(s => scopeNameKey(s) ? t(scopeNameKey(s)!) : s).join(', ')
}

/** replace a calendar feed or bookmarklet token; the old one keeps working for graceDays more days */
function replaceToken(accessToken: AccessToken, graceDays: number) {
    api().apiAccessTokenRotateCreate({id: accessToken.id!, accessTokenRotate: {graceDays}}).then(() => {
        loadAccessTokens()
    }).catch(err => {
        console.error(err)
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    })
}

</script>

<style scoped>

</style>