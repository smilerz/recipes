<template>

    <v-btn v-bind="props"
           :color="props.color"
           :variant="props.variant"
           :density="props.density"
           :icon="props.icon"
           :prepend-icon="props.prependIcon"
           :loading="props.loading"
           v-if="useUserPreferenceStore().activeSpace.aiEnabled">
        {{ props.text }}
        <v-menu activator="parent">
            <v-list>
                <v-list-item
                    v-for="provider in aiProviders"
                    :key="provider.id!"
                    @click="emit('selected', provider.id!)"
                >
                    <v-list-item-title>
                        {{ provider.name }}
                    </v-list-item-title>
                </v-list-item>
            </v-list>
        </v-menu>
    </v-btn>


</template>

<script setup lang="ts">

import {AiProvider} from "@/openapi";
import {api} from "@/api/client";
import {ref, watch} from "vue";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore.ts";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";


const emit = defineEmits(['selected'])

const props = defineProps({
    text: {type: String, default: 'AI'},
    color: {type: String, default: ''},
    variant: {type: undefined, default: undefined},
    density: {type: undefined, default: undefined},
    icon: {type: String, default: undefined},
    prependIcon: {type: String, default: undefined},
    loading: {type: Boolean, default: false},
})

const aiProviders = ref([] as AiProvider[])

// the providers are of no use (and the button is not shown) unless the space has AI switched on, which may only be known after the mount
watch(() => useUserPreferenceStore().activeSpace.aiEnabled, enabled => {
    if (enabled) loadAiProviders()
}, {immediate: true})

function loadAiProviders() {
    api().apiAiProviderList().then(r => {
        aiProviders.value = r.results
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    })
}

</script>


<style scoped>

</style>