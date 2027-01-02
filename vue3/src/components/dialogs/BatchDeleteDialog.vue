<template>
    <dialog-shell v-model="dialog"
                  :dirty="excluded.length > 0 && !updatedItems.length"
                  max-width="600px"
                  :activator="props.activator"
                  :title="$t('delete_title', {type: $t(genericModel.model.localizationKey)})"
                  :icon="genericModel.model.icon"
                  :loading="loading">
        {{ $t('BatchDeleteWarning') }}

        <request-state :request="summaryRead" bar-only></request-state>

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
            <v-btn color="error" @click="deleteAll()" :loading="loading || checking" :disabled="unchecked || !chosen.length">{{ !excluded.length && !blockedCount ? $t('Delete_All') : $t('Delete') }} ({{ chosen.length }})</v-btn>
        </template>
    </dialog-shell>

    <side-panel :model-value="affected != null" use-sheet :title="affected ? genericModel.getLabel(affected) : ''" @update:model-value="affected = null">
        <delete-affected-list v-if="affected" :key="affected.id" :model="props.model" :item-id="affected.id!"></delete-affected-list>
    </side-panel>
</template>

<script setup lang="ts">

import {computed, onMounted, PropType, ref, watch} from "vue";
import {useBatchSelection} from "@/composables/useBatchSelection";
import {EditorSupportedModels, EditorSupportedTypes, GenericModel, getGenericModelFromString} from "@/types/Models.ts";
import DialogShell from "@/components/dialogs/DialogShell.vue";
import {useI18n} from "vue-i18n";
import SidePanel from "@/components/common/SidePanel.vue";
import DeleteAffectedList from "@/components/display/DeleteAffectedList.vue";
import {fetchDeleteSummaries} from "@/utils/delete_summary";
import RequestState from "@/components/common/RequestState.vue";
import {useApiRequest} from "@/composables/useApiRequest";
import {DeleteSummary} from "@/openapi";

const emit = defineEmits(['change'])

const props = defineProps({
    model: {type: String as PropType<EditorSupportedModels>, required: true},
    items: {type: Array as PropType<Array<EditorSupportedTypes>>, required: true},
    activator: {type: String, default: 'parent'},
})

const {t} = useI18n()

const dialog = defineModel<boolean>({default: false})

const genericModel = getGenericModelFromString(props.model, t) || getGenericModelFromString('Food', t) as GenericModel

const {items: itemsToDelete, failedItems, updatedItems, excluded, chosen, loading, setIncluded, reset, runEach}
    = useBatchSelection<EditorSupportedTypes>('DELETE', item => !isBlocked(item))

const summaryRead = useApiRequest((_signal, ids: number[]) => fetchDeleteSummaries(genericModel.model.name, ids),
    // the bar in the dialog says it, with Retry
    {keep: 'clear', onError: false})
/** what each item would touch, by id; only the models with a delete check have it */
const summaries = computed(() => new Map<number, DeleteSummary>((summaryRead.data ?? []).map(row => [row.id!, row])))
const checking = computed(() => summaryRead.state === 'loading')
/** nothing can be deleted until it is known which items are blocked */
const unchecked = computed(() => checking.value || summaryRead.state === 'error')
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

function loadSummaries() {
    if (!genericModel.model.isAdvancedDelete) return
    summaryRead.run(itemsToDelete.value.map(item => item.id!))
}

watch(dialog, (newValue, oldValue) => {
    if(!oldValue && newValue){
        reset(props.items)
        affected.value = null
        loadSummaries()
    }
})

/**
 * loop through the items and delete them, one after another: deletes of tree siblings sent together race each other on the server
 */
async function deleteAll() {
    const deletedBefore = updatedItems.value.length
    await runEach(item => genericModel.destroy(item.id!))
    if (updatedItems.value.length > deletedBefore) emit('change')
}

</script>


<style scoped>

</style>