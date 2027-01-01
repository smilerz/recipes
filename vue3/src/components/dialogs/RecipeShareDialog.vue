<template>
    <dialog-shell v-model="dialog" dismiss="close" max-width="600px" :title="$t('Share')" :sub-title="recipe.name">
        <request-state v-if="linkRead.state === 'error'" :request="linkRead" bar-only></request-state>
        <v-text-field :label="$t('Link')" :model-value="shareLink.link" readonly :loading="loading">
            <template #append-inner>
                <btn-copy :copy-value="shareLink.link" color="" variant="plain"></btn-copy>
            </template>
        </v-text-field>

        <template #actions>
            <v-btn v-if="canShare" class="float-right" color="primary" prepend-icon="fa-solid fa-share-nodes" :disabled="!shareLink.link" @click="shareIntend()">{{ $t('Share') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import DialogShell from '@/components/dialogs/DialogShell.vue'
import {computed, PropType, watch} from "vue";
import {Recipe, RecipeFlat, RecipeOverview, ShareLink} from "@/openapi";
import {api} from "@/api/client";
import RequestState from "@/components/common/RequestState.vue";
import {useApiRequest} from "@/composables/useApiRequest";
import BtnCopy from "@/components/buttons/BtnCopy.vue";
import {useI18n} from "vue-i18n";

const props = defineProps({
    recipe: {type: Object as PropType<Recipe | RecipeFlat | RecipeOverview>, required: true}
})

const {t} = useI18n()

// v-model controlled, NOT a private ref + activator="parent" - nested inside the Actions
// v-menu, its own activator click couldn't coordinate with close-on-content-click (#14: the
// Actions menu never closed when Share opened).
const dialog = defineModel<boolean>({default: false})
const linkRead = useApiRequest(() => api().apiShareLinkRetrieve({id: props.recipe.id!}), {onError: 'CREATE_ERROR', keep: 'clear'})
const loading = computed(() => linkRead.state === 'loading')
const shareLink = computed(() => linkRead.data ?? {} as Partial<ShareLink>)
// the share sheet is the device's own; a browser without one has nothing for a Share button to open
const canShare = typeof navigator.share === 'function'

// watch change to dialog open and generate share link when dialog is opened
watch(dialog, (newValue, oldValue) => {
    if (!oldValue && newValue) {
        generateShareLink()
    }
})

/**
 * request api to generate share link
 */
function generateShareLink() {
    // the dialog is reused: the link of the recipe before must not be shown or shared as this one's
    linkRead.data = undefined
    linkRead.run()
}

/**
 * trigger navigator share event
 */
function shareIntend() {
    let shareData = {
        title: props.recipe.name,
        text: `${t("Check out this recipe: ")} ${props.recipe.name}`,
        url: shareLink.value.link,
    }
    // closing the share sheet without sharing rejects; the link stays on screen to copy
    navigator.share(shareData)?.catch(() => {})
}

</script>

<style scoped>

</style>