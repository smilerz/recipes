<template>
    <v-card :loading="loading"  class="mb-10">
        <v-closable-card-title
            :sub-title="$t(modelClass.model.localizationKey) + ((isChanged) ? ` (${$t('unsaved')})` : '')"
            :title="objectName"
            :icon="modelClass.model.icon"
            @close="closeDialog()"
            :hide-close="!dialog"
        ></v-closable-card-title>

        <v-divider></v-divider>
        <slot name="default">

        </slot>
        <v-divider></v-divider>
        <v-card-actions>
            <v-btn color="delete" prepend-icon="$delete" v-if="isUpdate && !modelClass.model.disableDelete && !modelClass.model.isAdvancedDelete" :disabled="loading" @click="confirmDelete()">
                {{ $t('Delete') }}
            </v-btn>
            <v-btn color="delete" prepend-icon="$delete" v-if="isUpdate && !modelClass.model.disableDelete && modelClass.model.isAdvancedDelete"
                   :to="{name: 'ModelDeletePage', params: {model: modelClass.model.name, id: props.editingObject.id!}}" :disabled="loading">{{ $t('Delete') }}
            </v-btn>

            <v-btn color="save" prepend-icon="$create" @click="emit('save')" v-if="!isUpdate && !modelClass.model.disableCreate" :loading="loading">{{ $t('Create') }}</v-btn>
            <v-btn color="save" prepend-icon="$save" @click="emit('save')" v-if="isUpdate && !modelClass.model.disableUpdate" :loading="loading"> {{ $t('Save') }}</v-btn>
        </v-card-actions>
    </v-card>

    <action-confirm-dialog ref="confirmDialog"></action-confirm-dialog>
</template>

<script setup lang="ts">

import ActionConfirmDialog from "@/components/dialogs/ActionConfirmDialog.vue";
import {useDeleteConfirm} from "@/composables/useDeleteConfirm";
import {EditorSupportedTypes, GenericModel} from "@/types/Models";
import VClosableCardTitle from "@/components/dialogs/VClosableCardTitle.vue";
import {onBeforeRouteLeave} from "vue-router";
import {onBeforeUnmount, onMounted, PropType} from "vue";
import {useDisplay} from "vuetify";
import {useI18n} from "vue-i18n";

const {mobile} = useDisplay()
const {t} = useI18n()
const {confirmDialog, askDelete} = useDeleteConfirm()

const emit = defineEmits(['save', 'delete', 'close'])

const props = defineProps({
    loading: {type: Boolean, default: false},
    dialog: {type: Boolean, default: false},
    objectName: {type: String, default: ''},
    modelClass: {type: GenericModel, default: null},
    editingObject: {type: {} as PropType<EditorSupportedTypes>, default: null},
    isUpdate: {type: Boolean, default: false},
    isChanged: {type: Boolean, default: false},
})

onMounted(() => {
    window.addEventListener("keydown", keyEvent)
})

onBeforeUnmount(() => {
    window.removeEventListener("keydown", keyEvent)
})

/**
 * asks whether to throw away the unsaved changes; with nothing changed there is nothing to ask
 */
async function confirmLeave(): Promise<boolean> {
    if (!props.isChanged) return true
    return !!(await confirmDialog.value?.open({title: t('Confirm'), message: t('WarnPageLeave'), confirmLabel: t('Confirm'), confirmColor: 'warning'}))
}

/**
 * before navigating to another page check for unsaved changes, if so ask first
 */
onBeforeRouteLeave(() => confirmLeave())

/**
 * if object was changed ask first, then emit close for parent to close dialog
 * does not trigger when user clicks outside of dialog
 */
async function closeDialog() {
    if (await confirmLeave()) emit('close')
}

async function confirmDelete() {
    if (await askDelete(t(props.modelClass.model.localizationKey), props.objectName)) emit('delete')
}

/**
 * add hotkey functionality to model editor
 * @param e
 */
function keyEvent(e: KeyboardEvent) {
    if (e.code === "KeyS" && e.ctrlKey) {
        e.preventDefault()
        emit('save')
    }
}

</script>


<style scoped>

</style>