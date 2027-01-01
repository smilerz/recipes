<template>
    <v-card class="ml-auto mr-auto" max-width="300px" prepend-avatar="../../assets/logo_color.svg" :title="$t('ImportIntoTandoor')" @click="dialog = true">

    </v-card>

    <dialog-shell v-model="dialog" max-width="800px" :title="$t('ImportIntoTandoor')">
        <template #toolbar>
            <tab-strip v-model="tab">
                <v-tab value="hosted">tandoor.dev</v-tab>
                <v-tab value="selfhosted">{{ $t('SelfHosted') }}</v-tab>
            </tab-strip>
        </template>

        <v-tabs-window v-model="tab">
            <v-tabs-window-item value="hosted">
                <p>{{ $t('AboutTandoor') }} <a href="https://tandoor.dev" target="_blank">{{$t('Learn_More')}}.</a></p>
                <p>{{ $t('ImportIntoTandoorHelp') }}</p>
                <v-list>
                    <v-list-item border>
                        <v-card-title>1. {{ $t('CreateAccount') }}</v-card-title>
                        <template #append>
                            <v-btn :aria-label="$t('Open')" :title="$t('Open')" icon="fa-solid fa-arrow-up-right-from-square" href="https://app.tandoor.dev" target="_blank"></v-btn>
                        </template>
                    </v-list-item>
                    <v-list-item border>
                        <v-card-title>2. {{ $t('Import') }}</v-card-title>
                        <template #append>
                            <v-btn :aria-label="$t('Import')" :title="$t('Import')" icon="fa-solid fa-paper-plane" :href="hostedImportUrl" target="_blank"></v-btn>
                        </template>
                    </v-list-item>
                </v-list>
            </v-tabs-window-item>
            <v-tabs-window-item value="selfhosted">
                <p>{{ $t('AboutTandoor') }} <a href="https://tandoor.dev" target="_blank">{{$t('Learn_More')}}.</a></p>
                <p>{{ $t('ImportIntoTandoorHelp') }}</p>

                <v-list-item border>
                    <v-card-title>1. {{ $t('URL') }}</v-card-title>
                    <v-text-field v-model="selfhostedUrl" :label="$t('Url')"></v-text-field>
                </v-list-item>
                <v-list-item border>
                    <v-card-title>2. {{ $t('Import') }}</v-card-title>
                    <template #append>
                        <v-btn :aria-label="$t('Import')" :title="$t('Import')" icon="fa-solid fa-paper-plane" :href="safeHref(selfhostedImportUrl)" :disabled="!safeHref(selfhostedImportUrl)" target="_blank"></v-btn>
                    </template>
                </v-list-item>

            </v-tabs-window-item>
        </v-tabs-window>
    </dialog-shell>
</template>


<script setup lang="ts">

import TabStrip from "@/components/common/TabStrip.vue"
import DialogShell from "@/components/dialogs/DialogShell.vue";
import {computed, ref} from "vue";
import {safeHref} from "@/utils/url_utils";

const hostedImportUrl = computed(() => {
    return 'https://app.tandoor.dev/recipe/import/?url=' + location.href
})

const selfhostedImportUrl = computed(() => {
    let selfhostedServerUrl = selfhostedUrl.value
    if (!selfhostedServerUrl.endsWith('/')) {
        selfhostedServerUrl += '/'
    }
    return selfhostedServerUrl + 'recipe/import/?url=' + location.href
})

const dialog = ref(false)
const tab = ref('hosted')
const selfhostedUrl = ref('')


</script>


<style scoped>

</style>