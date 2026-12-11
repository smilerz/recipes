<template>
    <!-- on a page the card must not clip: a card with hidden overflow is a scroll container of its own, and the sticky action bar would stick to it instead of to the page -->
    <v-card ref="card" :loading="loading" class="mb-10" :class="{'overflow-visible': !dialog}">
        <!-- in a dialog the header is pinned to the card and, on mobile, steps aside while the editor scrolls (see DialogShell); on a page it is as it was -->
        <v-closable-card-title
            :scroll-aware="dialog"
            :sub-title="$t(modelClass.model.localizationKey) + ((isChanged) ? ` (${$t('unsaved')})` : '')"
            :title="objectName"
            :icon="modelClass.model.icon"
            @close="closeDialog()"
            :hide-close="!dialog"
        >
            <template #toolbar v-if="$slots.toolbar">
                <slot name="toolbar"></slot>
            </template>
        </v-closable-card-title>

        <v-divider></v-divider>
        <!-- an editor gives its fields; a tabbed editor (own windows and forms) fills the whole body -->
        <slot name="body">
            <v-card-text>
                <v-form :disabled="loading">
                    <slot name="default"></slot>
                </v-form>
            </v-card-text>
        </slot>
        <v-divider v-if="!dialog"></v-divider>
        <dialog-actions>
            <v-btn color="error" prepend-icon="$delete" v-if="isUpdate && !modelClass.model.disableDelete && !modelClass.model.isAdvancedDelete" :disabled="loading" @click="confirmDelete()">
                {{ $t('Delete') }}
            </v-btn>
            <v-btn color="error" prepend-icon="$delete" v-if="isUpdate && !modelClass.model.disableDelete && modelClass.model.isAdvancedDelete"
                   :to="{name: 'ModelDeletePage', params: {model: modelClass.model.name, id: props.editingObject.id!}}" :disabled="loading">{{ $t('Delete') }}
            </v-btn>

            <template v-if="dialog">
                <v-spacer></v-spacer>
                <v-btn class="dialog-dismiss" variant="tonal" @click="closeDialog()">{{ $t('Cancel') }}</v-btn>
            </template>

            <v-btn color="success" prepend-icon="$create" @click="emit('save')" v-if="!isUpdate && !modelClass.model.disableCreate" :loading="loading">{{ $t('Create') }}</v-btn>
            <v-btn color="success" prepend-icon="$save" @click="emit('save')" v-if="isUpdate && !modelClass.model.disableUpdate" :loading="loading"> {{ $t('Save') }}</v-btn>
        </dialog-actions>
    </v-card>

    <action-confirm-dialog ref="confirmDialog"></action-confirm-dialog>
</template>

<script setup lang="ts">

import ActionConfirmDialog from "@/components/dialogs/ActionConfirmDialog.vue";
import DialogActions from "@/components/dialogs/DialogActions.vue";
import {SCROLL_CHROME_SCROLLER_KEY} from "@/composables/useScrollChrome";
import {useDeleteConfirm} from "@/composables/useDeleteConfirm";
import {EditorSupportedTypes, GenericModel} from "@/types/Models";
import VClosableCardTitle from "@/components/dialogs/VClosableCardTitle.vue";
import {onBeforeRouteLeave} from "vue-router";
import {computed, onBeforeUnmount, onMounted, PropType, provide, ref} from "vue";
import {useDisplay} from "vuetify";
import {useI18n} from "vue-i18n";

const {mobile} = useDisplay()
const {t} = useI18n()
const {confirmDialog, askDelete} = useDeleteConfirm()

// in a dialog the card is what scrolls, and the bars follow it (the card only exists once it is rendered); on a page the page scrolls,
// which the bar finds by itself
const card = ref<{ $el: HTMLElement } | null>(null)
provide(SCROLL_CHROME_SCROLLER_KEY, computed(() => (props.dialog ? card.value?.$el : null) ?? null))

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