<template>
    <model-editor-base
        :loading="loading"
        :dialog="dialog"
        @save="saveObject"
        @delete="deleteObject"
        @close="emit('close'); editingObjChanged = false"
        :is-update="isUpdate()"
        :is-changed="editingObjChanged"
        :model-class="modelClass"
        :object-name="editingObjName()"
        :editing-object="editingObj">

        <v-textarea :label="$t('Comment')" rows="2" v-model="editingObj.comment"></v-textarea>
        <v-row density="compact">
            <v-col cols="12" md="4">
                <v-label>{{ $t('Rating') }}</v-label>
                <br/>
                <v-rating v-model="editingObjRating" clearable hover density="compact"></v-rating>
            </v-col>
            <v-col cols="12" md="4">
                <v-number-input :label="$t('Servings')" v-model="editingObj.servings" :precision="2"></v-number-input>
            </v-col>
            <v-col cols="12" md="4">
                <date-input :label="$t('Date')" v-model="editingObj.createdAt"></date-input>

            </v-col>
        </v-row>

    </model-editor-base>

</template>

<script setup lang="ts">

import {computed, PropType} from "vue";
import {CookLog} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import DateInput from '@/components/inputs/DateInput.vue'

const props = defineProps({
    item: {type: {} as PropType<CookLog>, required: false, default: null},
    itemId: {type: [Number, String], required: false, default: undefined},
    itemDefaults: {type: {} as PropType<CookLog>, required: false, default: {} as CookLog},
    dialog: {type: Boolean, default: false}
})

const emit = defineEmits(['create', 'save', 'delete', 'close', 'changedState'])
const {initialize, deleteObject, saveObject, isUpdate, editingObjName, loading, editingObj, editingObjChanged, modelClass} = useModelEditorFunctions<CookLog>('CookLog', emit)
initialize(props)

// v-rating's v-model wants number|string|undefined; CookLog.rating is number|null|undefined
const editingObjRating = computed<number | undefined>({
    get: () => editingObj.value.rating ?? undefined,
    set: (v) => { editingObj.value.rating = v ?? null },
})

// object specific data (for selects/display)

</script>

<style scoped>

</style>