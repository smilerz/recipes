<template>
    <model-editor-base v-bind="inviteBase" :dialog="dialog">
        <v-text-field :label="$t('Email')" v-model="editingObj.email"></v-text-field>
        <model-select :label="$t('Role')" model="Group" :items="groups" v-model="editingObj.group"></model-select>
        <model-select model="Household" :label="$t('Household')" v-model="editingObj.household" allow-create></model-select>
        <date-input :label="$t('Valid Until')" v-model="editingObj.validUntil"></date-input>
        <v-textarea :label="$t('Note')" v-model="editingObj.internalNote"></v-textarea>
        <v-checkbox :label="$t('Reusable')" v-model="editingObj.reusable"></v-checkbox>
        <v-text-field :label="$t('Link')" readonly :model-value="inviteLinkUrl(editingObj)" v-if="isUpdate()">
            <template #append-inner>
                <btn-copy variant="plain" color="" :copy-value="inviteLinkUrl(editingObj)"></btn-copy>
            </template>
        </v-text-field>
    </model-editor-base>

</template>

<script setup lang="ts">

import DateInput from '@/components/inputs/DateInput.vue'
import {computed, ref} from "vue";
import {Group, InviteLink} from "@/openapi";
import {api} from "@/api/client";
import {MessageType, useMessageStore} from "@/stores/MessageStore"
import {DateTime} from "luxon";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import BtnCopy from "@/components/buttons/BtnCopy.vue";
import {useDjangoUrls} from "@/composables/useDjangoUrls.ts";
import {useI18n} from "vue-i18n";
import ModelSelect from "@/components/inputs/ModelSelect.vue";

const {t} = useI18n()

const props = defineProps(modelEditorProps<InviteLink>())

const emit = defineEmits(modelEditorEmits)
const {initialize, saveObject: baseSaveObject, isUpdate, editingObj, editorBase} = useModelEditorFunctions<InviteLink>('InviteLink', emit)
const inviteBase = computed(() => ({...editorBase.value, onSave: saveObject}))

// object specific data (for selects/display)
const groups = ref([] as Group[])

initialize(props, {
    newItemFunction: () => {
        editingObj.value.validUntil = DateTime.now().plus({month: 1}).toJSDate()
        // the least privileged role, whatever order the server lists them in
        editingObj.value.group = groups.value.find(g => g.name === 'guest') ?? groups.value[0]
    },
}, {
    before: () => api().apiGroupList().then(r => {
        groups.value = r
    }),
})

/**
 * returns url for invite link
 * @param inviteLink InviteLink object to create url for
 */
function inviteLinkUrl(inviteLink: InviteLink) {
    return useDjangoUrls().getFullUrl(`/invite/${inviteLink.uuid}`)
}

/**
 * Custom save handler that shows warning when email fails for new invite links.
 * Base saveObject already shows CREATE_SUCCESS, so we only add a warning for failures.
 */
function saveObject() {
    const wasCreate = !isUpdate()
    const emailProvided = !!editingObj.value.email

    return baseSaveObject()?.then((r: InviteLink) => {
        // Show warning only when email was expected but failed
        if (wasCreate && emailProvided && r && !r.emailSent) {
            useMessageStore().addMessage(
                MessageType.WARNING,
                t('InviteLinkCreatedEmailFailed'),
                8000
            )
        }
        return r
    })
}

</script>

<style scoped>

</style>