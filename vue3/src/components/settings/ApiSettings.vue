<template>
    <v-form>
        <p class="text-h6">{{ $t('API') }}</p>
        <v-divider class="mb-3"></v-divider>

        <v-row>
            <database-link-col prepend-icon="fa-solid fa-terminal" :href="useDjangoUrls().getDjangoUrl('api')" :lg="6" :title="$t('API_Browser')"></database-link-col>
            <database-link-col prepend-icon="fa-solid fa-laptop-code" :href="useDjangoUrls().getDjangoUrl('/docs/api/')" :lg="6"
                               :title="$t('API_Documentation')"></database-link-col>
        </v-row>

        <v-row>
            <v-col>

                <v-alert color="error" variant="tonal">
                    The API is made for developers to interact with the application.
                    It is possible to break things using the API so be careful and create a backup first.
                    The API definition can and will change in the future, make sure to read the changelog to spot changes early
                    on.
                </v-alert>
            </v-col>
        </v-row>

        <v-row>
            <v-col>
                Authentication works by proving the word <code>Bearer</code> followed by an API Token as a request Authorization
                header as shown below. <br/>
                <code>Authorization: Bearer TOKEN</code> -or-<br/>
                <code>curl -X GET http://your.domain.com/api/recipe/ -H 'Authorization:
                    Bearer TOKEN'</code>

                <br/>
                <br/>
                You can have multiple tokens and each token can have its own scope. {{ $t('TokenScopesHelp') }}

                <v-list density="compact" class="mt-2" data-test="scope-help">
                    <v-list-item v-for="s in TOKEN_SCOPES" :key="s.scope">
                        <v-list-item-title class="font-weight-bold">{{ $t(s.nameKey) }}</v-list-item-title>
                        <div class="text-body-2 text-medium-emphasis text-wrap">{{ $t(s.helpKey) }}</div>
                    </v-list-item>
                </v-list>
                <p class="mt-2">{{ $t('TokenLinkHelp') }}</p>

                <v-alert color="warning" variant="tonal">Make sure to save your token after creation as they cannot be viewed afterwards.</v-alert>
            </v-col>

        </v-row>

        <v-btn prepend-icon="$create" color="create" class="mt-2">{{ $t('New') }}
            <model-edit-dialog model="AccessToken" @create="loadAccessTokens()" :close-after-create="false"></model-edit-dialog>
        </v-btn>

        <v-list class="mt-2" border>
            <v-list-item v-for="at in accessTokenList" :key="at.id" data-test="token-row">
                <v-list-item-title class="font-weight-bold">{{ $t(describeToken(at.scope).nameKey) }}</v-list-item-title>
                <div class="text-body-2 text-medium-emphasis text-wrap">
                    {{ $t(describeToken(at.scope).helpKey) }}
                    <span v-if="describeToken(at.scope).kind === 'api'">({{ scopeNames(at.scope) }})</span>
                </div>
                <code class="d-block text-body-2 text-break my-1">{{ at.token }}</code>
                <v-chip v-if="isOldLink(at)" color="warning" size="small" data-test="old-link">
                    {{ $t('OldLinkStopsWorking', {date: DateTime.fromJSDate(at.expires).toLocaleString(DateTime.DATE_FULL)}) }}
                </v-chip>
                <link-token-details v-else-if="describeToken(at.scope).replaceable" :created="at.created" :expires="at.expires" @rotate="replaceToken(at, $event)"></link-token-details>
                <div v-else class="text-body-2 text-medium-emphasis">{{ $t('ExpiresOn', {date: DateTime.fromJSDate(at.expires).toLocaleString(DateTime.DATE_FULL)}) }}</div>
                <template #append>
                    <v-chip color="error" class="me-2" v-if="at.expires < DateTime.now().toJSDate()">{{ $t('Expired') }}</v-chip>
                    <v-btn color="edit">
                        <v-icon icon="$edit"></v-icon>
                        <model-edit-dialog model="AccessToken" :item="at" class="mt-2" @delete="loadAccessTokens()"></model-edit-dialog>
                    </v-btn>
                </template>
            </v-list-item>
        </v-list>


    </v-form>
</template>


<script setup lang="ts">

import {computed, onMounted, ref} from "vue";
import {AccessToken, ApiApi} from "@/openapi";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import {DateTime} from "luxon";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import DatabaseLinkCol from "@/components/display/DatabaseLinkCol.vue";
import {useDjangoUrls} from "@/composables/useDjangoUrls.ts";
import LinkTokenDetails from "@/components/display/LinkTokenDetails.vue";
import {describeToken, scopeNameKey, TOKEN_SCOPES} from "@/utils/access_token_utils";
import {useI18n} from "vue-i18n";

const {t} = useI18n()
const accessTokenList = ref([] as AccessToken[])

onMounted(() => {
    loadAccessTokens()
})

function loadAccessTokens() {
    const api = new ApiApi()
    api.apiAccessTokenList().then(r => {
        accessTokenList.value = r
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    })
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
    new ApiApi().apiAccessTokenRotateCreate({id: accessToken.id!, accessTokenRotate: {graceDays}}).then(() => {
        loadAccessTokens()
    }).catch(err => {
        console.error(err)
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    })
}

</script>

<style scoped>

</style>