<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">
        <v-text-field :label="$t('Name')" v-model="editingObj.name"></v-text-field>
        <v-textarea :label="$t('Description')" v-model="editingObj.description"></v-textarea>


        <v-text-field :label="$t('APIKey')" v-model="editingObj.apiKey"></v-text-field>

        <v-combobox :label="$t('Model')" :items="aiModels" v-model="editingObj.modelName" hide-details>

        </v-combobox>

        <p class="mt-2 mb-2">{{ $t('AiModelHelp') }} <a href="https://docs.litellm.ai/docs/providers" target="_blank">LiteLLM</a></p>

        <v-checkbox :label="$t('LogCredits')" :hint="$t('LogCreditsHelp')" v-model="editingObj.logCreditCost" v-if="useUserPreferenceStore().userSettings.user.isSuperuser" persistent-hint
                    class="mb-2"></v-checkbox>
        <v-text-field :label="$t('Url')" v-model="editingObj.url" :hint="$t('AllowedAiUrlHelp')"></v-text-field>

        <v-checkbox :label="$t('Global')" :hint="$t('GlobalHelp')" v-model="globalProvider" v-if="useUserPreferenceStore().userSettings.user.isSuperuser" persistent-hint
                    class="mb-2"></v-checkbox>

    </model-editor-base>

</template>

<script setup lang="ts">

import {onMounted, ref, watch} from "vue";
import {AiProvider} from "@/openapi";

import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";
import editor from "mavon-editor";


const props = defineProps(modelEditorProps<AiProvider>())

const emit = defineEmits(modelEditorEmits)
const {setupState, editingObj, editorBase} = useModelEditorFunctions<AiProvider>('AiProvider', emit)

/**
 * watch prop changes and re-initialize editor
 * required to embed editor directly into pages and be able to change item from the outside
 */
watch([() => props.item, () => props.itemId], () => {
    initializeEditor()
})

// object specific data (for selects/display)
const aiModels = ref(['gemini/gemini-2.5-pro', 'gemini/gemini-2.5-flash', 'gemini/gemini-2.5-flash-lite', 'gpt-5', 'gpt-5-mini', 'gpt-5-nano'])

const globalProvider = ref(false)

watch(() => globalProvider.value, () => {
    if (globalProvider.value) {
        editingObj.value.space = undefined
    } else {
        editingObj.value.space = useUserPreferenceStore().activeSpace.id!
    }
})

onMounted(() => {
    initializeEditor()
})

/**
 * component specific state setup logic
 */
function initializeEditor() {
    setupState(props.item, props.itemId, {
        itemDefaults: props.itemDefaults,
        newItemFunction: () => {
            editingObj.value.logCreditCost = true
            editingObj.value.space = useUserPreferenceStore().activeSpace.id!
        },
    }).then(() => {
        globalProvider.value = editingObj.value.space == undefined
    })
}


</script>

<style scoped>

</style>