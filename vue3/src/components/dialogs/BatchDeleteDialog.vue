<template>
    <dialog-shell v-model="dialog"
                  :dirty="excluded.length > 0 && !updatedItems.length"
                  max-width="600px"
                  :activator="props.activator"
                  :title="$t('delete_title', {type: $t(genericModel.model.localizationKey)})"
                  :icon="genericModel.model.icon"
                  :loading="loading">
        {{ $t('BatchDeleteConfirm') }}

        <!-- select all can hand over thousands: only the rows in view are drawn -->
        <v-virtual-scroll :items="itemsToDelete" item-key="id" max-height="50vh">
            <template #default="{item}">
                <v-list-item :key="item.id">
                    <template #prepend>
                        <v-checkbox-btn :model-value="!excluded.includes(item.id!)" :disabled="loading || updatedItems.includes(item)"
                                        :aria-label="genericModel.getLabel(item)" @update:model-value="setIncluded(item, $event)"></v-checkbox-btn>
                    </template>
                    {{ genericModel.getLabel(item) }}
                    <template #append>
                        <v-icon icon="fa-solid fa-xmark" color="error" variant="tonal" v-if="failedItems.includes(item)"></v-icon>
                        <v-icon icon="fa-solid fa-check" color="success"  variant="tonal" v-else-if="updatedItems.includes(item)"></v-icon>
                        <v-icon icon="fa-solid  fa-circle-notch fa-spin"  variant="tonal" color="info" v-else-if="loading"></v-icon>

                        <v-btn :aria-label="$t('Open')" :title="$t('Open')" icon="fa-solid fa-up-right-from-square" :to="{name: 'IngredientEditorPage', query: {food_id: item.id}}"
                                             v-if="genericModel.model.name == 'Food' && failedItems.includes(item)"  size="small"></v-btn>
                        <v-btn :aria-label="$t('Open')" :title="$t('Open')" icon="fa-solid fa-up-right-from-square" :to="{name: 'IngredientEditorPage', query: {unit_id: item.id}}"
                                             v-if="genericModel.model.name == 'Unit' && failedItems.includes(item)" size="small"></v-btn>
                    </template>
                </v-list-item>
            </template>
        </v-virtual-scroll>
        <p class="font-italic text-disabled">{{$t('BatchDeleteHelp')}}</p>

        <template #actions>
            <v-btn color="error" @click="deleteAll()" :loading="loading" :disabled="!chosen.length">{{ !excluded.length ? $t('Delete_All') : $t('Delete') }} ({{ chosen.length }})</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import {computed, onMounted, PropType, ref, watch} from "vue";
import {EditorSupportedModels, EditorSupportedTypes, GenericModel, getGenericModelFromString} from "@/types/Models.ts";
import {settleInGroups} from "@/utils/settle_in_groups";
import DialogShell from "@/components/dialogs/DialogShell.vue";
import {useI18n} from "vue-i18n";

const emit = defineEmits(['change'])

const props = defineProps({
    model: {type: String as PropType<EditorSupportedModels>, required: true},
    items: {type: Array as PropType<Array<EditorSupportedTypes>>, required: true},
    activator: {type: String, default: 'parent'},
})

const {t} = useI18n()

const dialog = defineModel<boolean>({default: false})
const loading = ref(false)

const genericModel = getGenericModelFromString(props.model, t) || getGenericModelFromString('Food', t) as GenericModel

const itemsToDelete = ref<EditorSupportedTypes[]>([])
const failedItems = ref<EditorSupportedTypes[]>([])
const updatedItems = ref<EditorSupportedTypes[]>([])
// unchecked items stay in the list and are left alone
const excluded = ref<number[]>([])

function setIncluded(item: EditorSupportedTypes, included: boolean) {
    excluded.value = included ? excluded.value.filter(id => id !== item.id) : [...excluded.value, item.id!]
}
const chosen = computed(() => itemsToDelete.value.filter(item => !excluded.value.includes(item.id!) && !updatedItems.value.includes(item)))

watch(dialog, (newValue, oldValue) => {
    if(!oldValue && newValue){
        itemsToDelete.value = JSON.parse(JSON.stringify(props.items))
        excluded.value = []
    }
})

/**
 * loop through the items and delete them
 */
function deleteAll() {
    loading.value = true

    settleInGroups(chosen.value, item => genericModel.destroy(item.id!).then(() => {
        updatedItems.value.push(item)
    }).catch(() => {
        failedItems.value.push(item)
    })).then(() => {
        loading.value = false
        emit('change')
    })
}

</script>


<style scoped>

</style>