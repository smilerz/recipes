<template>
    <v-btn icon="$help" variant="plain" size="small" :aria-label="$t('Help')" data-test="api-help" @click="dialog = true"></v-btn>

    <v-dialog v-model="dialog" max-width="700px">
        <v-card>
            <v-closable-card-title v-model="dialog" :title="$t('ApiTokenHelpTitle')"></v-closable-card-title>
            <v-card-text>
                <p>{{ $t('ApiAuthHelp') }}</p>
                <pre class="my-2 text-pre-wrap text-break"><code>Authorization: Bearer TOKEN</code></pre>
                <pre class="my-2 text-pre-wrap text-break"><code>curl -X GET http://your.domain.com/api/recipe/ -H 'Authorization: Bearer TOKEN'</code></pre>

                <p class="font-weight-bold mt-4">{{ $t('TokenScopes') }}</p>
                <p>{{ $t('TokenScopesHelp') }}</p>
                <v-list density="compact">
                    <v-list-item v-for="s in TOKEN_SCOPES" :key="s.scope">
                        <v-list-item-title class="font-weight-bold">{{ $t(s.nameKey) }}</v-list-item-title>
                        <div class="text-body-2 text-medium-emphasis text-wrap">{{ $t(s.helpKey) }}</div>
                    </v-list-item>
                </v-list>

                <p class="mt-2">{{ $t('TokenRotateHelp') }}</p>
                <p class="mt-2">{{ $t('ApiChangesHelp') }}</p>
            </v-card-text>
        </v-card>
    </v-dialog>
</template>

<script setup lang="ts">
import {ref} from 'vue'
import VClosableCardTitle from '@/components/dialogs/VClosableCardTitle.vue'
import {TOKEN_SCOPES} from '@/utils/access_token_utils'

const dialog = ref(false)
</script>
