<template>
    <dialog-shell v-model="dialog" max-width="600px" :title="$t('Share')" :sub-title="recipe.name">
        <v-text-field :label="$t('Link')" v-model="shareLink.link" :loading="loading">
            <template #append-inner>
                <btn-copy :copy-value="shareLink.link" color="" variant="plain"></btn-copy>
            </template>
        </v-text-field>

        <template #actions>
            <v-btn class="float-right" @click="dialog = false">{{ $t('Close') }}</v-btn>
            <v-btn class="float-right" color="success" prepend-icon="fa-solid fa-share-nodes" @click="shareIntend()">{{ $t('Share') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import DialogShell from '@/components/dialogs/DialogShell.vue'
import {onMounted, PropType, ref, watch} from "vue";
import {ApiApi, Recipe, RecipeFlat, RecipeOverview, ShareLink} from "@/openapi";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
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
const loading = ref(false)
const shareLink = ref({} as ShareLink)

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
    let api = new ApiApi()
    loading.value = true

    api.apiShareLinkRetrieve({id: props.recipe.id!}).then(r => {
        shareLink.value = r
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    }).finally(() => {
        loading.value = false
    })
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
    navigator.share(shareData)
}

</script>

<style scoped>

</style>