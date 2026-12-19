<template>
    <dialog-shell v-model="dialog"
                  :dirty="excluded.length > 0 && !updatedItems.length"
                  max-width="600px"
                  :activator="props.activator"
                  :title="$t('delete_title', {type: $t(genericModel.model.localizationKey)})"
                  :icon="genericModel.model.icon"
                  :loading="loading">
        {{ $t('BatchDeleteWarning') }}

        <v-list>
            <v-list-item v-for="item in itemsToDelete" :key="item.id">
                <template #prepend>
                    <v-checkbox-btn :model-value="!excluded.includes(item.id!) && !isBlocked(item)" :disabled="loading || updatedItems.includes(item) || isBlocked(item)"
                                    :aria-label="genericModel.getLabel(item)" @update:model-value="setIncluded(item, $event)"></v-checkbox-btn>
                </template>
                {{ genericModel.getLabel(item) }}
                <!-- what it would take with it; a tap lists it in a sheet over the dialog, so the ticks stay -->
                <v-btn v-if="countsOf(item).length" variant="text" size="small" class="d-flex px-0 text-none" data-test="delete-counts"
                       :color="isBlocked(item) ? 'error' : 'warning'" @click="affected = item">
                    {{ countsOf(item).join(' · ') }}
                </v-btn>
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
        </v-list>

        <template #actions>
            <v-btn color="error" @click="deleteAll()" :loading="loading || checking" :disabled="checking || !chosen.length">{{ !excluded.length && !blockedCount ? $t('Delete_All') : $t('Delete') }} ({{ chosen.length }})</v-btn>
        </template>
    </dialog-shell>

    <side-panel :model-value="affected != null" use-sheet :title="affected ? genericModel.getLabel(affected) : ''" @update:model-value="affected = null">
        <delete-affected-list v-if="affected" :key="affected.id" :model="props.model" :item-id="affected.id!"></delete-affected-list>
    </side-panel>
</template>

<script setup lang="ts">

import {computed, onMounted, PropType, ref, watch} from "vue";
import {EditorSupportedModels, EditorSupportedTypes, GenericModel, getGenericModelFromString} from "@/types/Models.ts";
import DialogShell from "@/components/dialogs/DialogShell.vue";
import {useI18n} from "vue-i18n";
import SidePanel from "@/components/common/SidePanel.vue";
import DeleteAffectedList from "@/components/display/DeleteAffectedList.vue";
import {deleteSummaries} from "@/utils/delete_summary";
import {DeleteSummary} from "@/openapi";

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
const chosen = computed(() => itemsToDelete.value.filter(item => !excluded.value.includes(item.id!) && !updatedItems.value.includes(item) && !isBlocked(item)))

/** what each item would touch, by id; only the models with a delete check have it */
const summaries = ref(new Map<number, DeleteSummary>())
const checking = ref(false)
const affected = ref<EditorSupportedTypes | null>(null)

const isBlocked = (item: EditorSupportedTypes) => (summaries.value.get(item.id!)?.protecting ?? 0) > 0
const blockedCount = computed(() => itemsToDelete.value.filter(isBlocked).length)

function countsOf(item: EditorSupportedTypes): string[] {
    const summary = summaries.value.get(item.id!)
    if (!summary) return []
    return ([['DeleteBlockedCount', summary.protecting], ['DeleteCascadeCount', summary.cascading], ['DeleteChangeCount', summary.nulling]] as const)
        .filter(([, count]) => count > 0)
        .map(([key, count]) => t(key, {count}))
}

/** nothing can be deleted until it is known which items are blocked */
function loadSummaries() {
    summaries.value = new Map()
    if (!genericModel.model.isAdvancedDelete) return
    checking.value = true
    deleteSummaries(genericModel.model.name, itemsToDelete.value.map(item => item.id!))
        .then(rows => summaries.value = new Map(rows.map(row => [row.id!, row])))
        .finally(() => checking.value = false)
}

watch(dialog, (newValue, oldValue) => {
    if(!oldValue && newValue){
        itemsToDelete.value = JSON.parse(JSON.stringify(props.items))
        excluded.value = []
        affected.value = null
        loadSummaries()
    }
})

/**
 * loop through the items and delete them
 */
function deleteAll() {
    let promises: Promise<any>[] = []
    loading.value = true

    chosen.value.forEach(item => {
        promises.push(genericModel.destroy(item.id!).then((r: any) => {
            updatedItems.value.push(item)
        }).catch((err: any) => {
            failedItems.value.push(item)
        }))
    })

    Promise.allSettled(promises).then(() => {
        loading.value = false
        emit('change')
    })
}

</script>


<style scoped>

</style>