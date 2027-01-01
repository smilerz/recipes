<template>
    <v-dialog max-width="1400" :activator="dialogActivator" v-model="dialog" :persistent="editingObjChangedState || props.persistent">
        <component :is="editorComponent" :item="props.item" :item-id="props.itemId" @create="createEvent" @save="saveEvent" @delete="deleteEvent" dialog @close="dialog = false; " @changed-state="(state:boolean) => {editingObjChangedState = state}" :itemDefaults="props.itemDefaults" v-bind="props.disabledFields.length ? {disabledFields: props.disabledFields} : {}"></component>
    </v-dialog>
</template>

<script setup lang="ts">


import {defineAsyncComponent, PropType, ref, shallowRef, watch} from "vue";
import {EditorSupportedModels, getGenericModelFromStringOrDefault} from "@/types/Models";
import {useI18n} from "vue-i18n";
import {MealPlan} from "@/openapi";

const {t} = useI18n()

const emit = defineEmits(['create', 'save', 'delete'])

const props = defineProps({
    model: { type: String as PropType<EditorSupportedModels>, required: true, },
    activator: {default: 'parent'},
    // Genuinely polymorphic: the editor component (and its expected item shape) is resolved
    // dynamically from `model` via `editorComponent` below, so this can't be narrowed further.
    item: {type: Object as PropType<any>, default: null},
    itemId: {type: [Number, String], required: false, default: undefined},
    itemDefaults: {required: false},
    disabledFields: {type: Array as PropType<string[]>, default: () => []},
    closeAfterCreate: {default: true},
    closeAfterSave: {default: true},
    closeAfterDelete: {default: true},
    // OR'd with the internal editingObjChangedState-driven persistence. Lets a caller
    // force persistent (ignore click-outside/escape) independent of form-dirty state -
    // e.g. briefly after opening, so a rapid double-click's second click landing on the
    // scrim (which renders over the activator almost instantly) doesn't close the dialog.
    persistent: {type: Boolean, default: false},
})

const editorComponent = shallowRef(getGenericModelFromStringOrDefault(props.model, t).model.editorComponent)

const dialog = defineModel<boolean|undefined>({default: undefined})
const dialogActivator = (dialog.value !== undefined) ? undefined : props.activator

const editingObjChangedState = ref(false)

/**
 * for some reason editorComponent is not updated automatically when prop is changed
 * because of this watch prop changes and update manually if prop is changed
 */
watch(() => props.model, () => {
    editorComponent.value = getGenericModelFromStringOrDefault(props.model, t).model.editorComponent
})

/**
 * Allow opening the model edit dialog through v-model property of the dialog by watching for model changes
 */
watch(dialog, (value, oldValue, onCleanup) => {
    dialog.value = !!value
    // the editor goes with the dialog, and its unsaved changes with it: the next one opened does not report none
    if (!value) editingObjChangedState.value = false
})

/**
 * forward event to parent component and handle closing the editor if configured to do so
 * @param arg model object from editor component
 */
function createEvent(arg: any) {
    emit('create', arg)
    dialog.value = dialog.value && !props.closeAfterCreate
}

/**
 * forward event to parent component and handle closing the editor if configured to do so
 * @param arg model object from editor component
 */
function saveEvent(arg: any) {
    emit('save', arg)
    dialog.value = dialog.value && !props.closeAfterSave
}

/**
 * forward event to parent component and handle closing the editor if configured to do so
 * @param arg model object from editor component
 */
function deleteEvent(arg: any) {
    emit('delete', arg)
    dialog.value = dialog.value && !props.closeAfterDelete
}

</script>

<style scoped>

</style>