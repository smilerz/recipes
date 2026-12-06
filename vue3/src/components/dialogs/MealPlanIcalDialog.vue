<template>
    <dialog-shell v-model="dialog" max-width="600px" :title="$t('CalendarFeed')" icon="fa-solid fa-calendar-days" :loading="link.loading.value">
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

        <template #actions>
            <v-spacer></v-spacer>
            <v-btn prepend-icon="$download" :href="icalUrl">{{$t('Download')}}</v-btn>
            <v-btn @click="dialog = false">{{ $t('Close') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">
import {computed, onMounted} from 'vue';

import DialogShell from "@/components/dialogs/DialogShell.vue";
import BtnCopy from "@/components/buttons/BtnCopy.vue";
import LinkTokenDetails from "@/components/display/LinkTokenDetails.vue";
import {useDjangoUrls} from "@/composables/useDjangoUrls.ts";
import {useLinkToken} from "@/composables/useLinkToken";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";

const {getFullUrl} = useDjangoUrls()

const dialog = defineModel<boolean>({default: false})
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
