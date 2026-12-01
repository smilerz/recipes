<template>
    <v-dialog max-width="600px" v-model="dialog">
        <template #activator="{ props }">
            <v-list-item v-bind="props" prepend-icon="fa-solid fa-calendar-days" link>
                {{ $t('CalendarFeed') }}
            </v-list-item>
        </template>
        <v-card :loading="link.loading.value">
            <v-closable-card-title v-model="dialog" :title="$t('CalendarFeed')" icon="fa-solid fa-calendar-days"></v-closable-card-title>

            <v-card-text>
                <p class="mb-4">{{ $t('CalendarIcsHelp') }}</p>
                <v-text-field
                    v-model="icalUrl"
                    :label="$t('Calendar_URL')"
                    readonly
                >
                    <template #append-inner>
                        <btn-copy icon variant="plain" color="" :copyValue="icalUrl"></btn-copy>
                    </template>
                </v-text-field>
                <link-token-details :created="link.created.value" :expires="link.expires.value" :loading="link.loading.value" @rotate="replaceLink"></link-token-details>
            </v-card-text>
            <v-card-actions>
                <v-spacer></v-spacer>
                <v-btn prepend-icon="$download" :href="icalUrl">{{$t('Download')}}</v-btn>
                <v-btn @click="dialog = false">{{ $t('Close') }}</v-btn>
            </v-card-actions>
        </v-card>
    </v-dialog>
</template>

<script setup lang="ts">
import {computed, onMounted, ref} from 'vue';

import VClosableCardTitle from "@/components/dialogs/VClosableCardTitle.vue";
import BtnCopy from "@/components/buttons/BtnCopy.vue";
import LinkTokenDetails from "@/components/display/LinkTokenDetails.vue";
import {useDjangoUrls} from "@/composables/useDjangoUrls.ts";
import {useLinkToken} from "@/composables/useLinkToken";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";

const {getFullUrl} = useDjangoUrls()

const dialog = ref(false);
const link = useLinkToken('mealplan')

const icalUrl = computed(() => {
    return getFullUrl('/api/meal-plan/ical/') + "?access_token=" + link.token.value
})

onMounted(() => {
    link.load().catch(err => {
        console.error(err)
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    })
})

function replaceLink(graceDays: number) {
    link.rotate(graceDays).catch(err => {
        console.error(err)
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    })
}

</script>
