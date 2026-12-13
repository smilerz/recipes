<template>
    <dialog-shell v-model="dialog"
                  :dirty="dirty"
                  max-width="600px"
                  :activator="props.activator"
                  :title="$t('merge_title', {type: $t(genericModel.model.localizationKey)})"
                  :icon="genericModel.model.icon"
                  :loading="loading">
        {{ $t('merge_checked', {type: $t(genericModel.model.localizationKey)}) }}
        <model-select :model="props.model" v-model="target" allow-create></model-select>

        <v-row>
            <v-col>
                <!-- select all can hand over thousands: only the rows in view are drawn -->
                <v-virtual-scroll :items="sourceItems" item-key="id" max-height="50vh">
                    <template #default="{item}">
                        <v-list-item :key="item.id">
                            <template #prepend>
                                <v-checkbox-btn :model-value="!excluded.includes(item.id!)" :disabled="loading || updatedItems.includes(item)"
                                                :aria-label="genericModel.getLabel(item)" @update:model-value="setIncluded(item, $event)"></v-checkbox-btn>
                            </template>
                            {{ genericModel.getLabel(item) }}

                            <template #append>
                                <v-icon icon="fa-solid fa-xmark" color="error" variant="tonal" v-if="failedItems.includes(item)"></v-icon>
                                <v-icon icon="fa-solid fa-check" color="success" variant="tonal" v-else-if="updatedItems.includes(item)"></v-icon>
                                <v-icon icon="fa-solid  fa-circle-notch fa-spin" variant="tonal" color="info" v-else-if="loading"></v-icon>
                            </template>
                        </v-list-item>
                    </template>
                </v-virtual-scroll>
                <v-list>

                    <v-list-item class="text-center">
                        <v-icon icon="fa-solid fa-arrow-down" class="mt-4 mb-4"></v-icon>
                    </v-list-item>

                    <v-list-item class="text-center" border>
                        <span v-if="!target">?</span>
                        <span v-else>{{ genericModel.getLabel(target) }}</span>
                    </v-list-item>
                </v-list>
            </v-col>
        </v-row>

        <v-checkbox :label="$t('Automate')" v-model="automate" :hint="$t('MergeAutomateHelp')" persistent-hint v-if="genericModel.model.mergeAutomation"></v-checkbox>

        <template #actions>
            <v-btn color="warning" @click="mergeModel()" :loading="loading" :disabled="!target || !chosen.length">{{ $t('Merge') }} ({{ chosen.length }})</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import ModelSelect from "@/components/inputs/ModelSelect.vue";
import {computed, PropType, ref, watch} from "vue";
import {EditorSupportedModels, EditorSupportedTypes, getGenericModelFromStringOrDefault} from "@/types/Models";
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";
import {useI18n} from "vue-i18n";
import {settleInGroups} from "@/utils/settle_in_groups";
import DialogShell from "@/components/dialogs/DialogShell.vue";
import {useUnsavedInput} from '@/composables/useUnsavedInput'
import {ApiApi, Automation} from "@/openapi";

const emit = defineEmits(['change'])

const props = defineProps({
    model: {type: String as PropType<EditorSupportedModels>, required: true},
    source: {type: Array as PropType<Array<EditorSupportedTypes>>, required: true},
    activator: {type: String, default: 'parent'},
})

const {t} = useI18n()

const dialog = defineModel<boolean>({default: false})
const loading = ref(false)
const automate = ref(false)

const genericModel = getGenericModelFromStringOrDefault(props.model, t)
const target = ref<null | EditorSupportedTypes>(null)

const {dirty} = useUnsavedInput(dialog, () => ({target: target.value?.id, automate: automate.value}))

const sourceItems = ref<EditorSupportedTypes[]>([])
const failedItems = ref<EditorSupportedTypes[]>([])
const updatedItems = ref<EditorSupportedTypes[]>([])

watch(dialog, (newValue, oldValue) => {
    if (!oldValue && newValue) {
        sourceItems.value = JSON.parse(JSON.stringify(props.source))
        target.value = null
        updatedItems.value = []
        failedItems.value = []
        automate.value = false
        excluded.value = []
    }
})

// unchecked items stay in the list and are left out of the merge
const excluded = ref<number[]>([])
const chosen = computed(() => sourceItems.value.filter(item => !excluded.value.includes(item.id!) && !updatedItems.value.includes(item)))

function setIncluded(item: EditorSupportedTypes, included: boolean) {
    excluded.value = included ? excluded.value.filter(id => id !== item.id) : [...excluded.value, item.id!]
}

/**
 * merge source into selected target
 */
function mergeModel() {
    let api = new ApiApi()

    if (target.value != null) {
        loading.value = true
        const mergeTarget: EditorSupportedTypes = target.value

        settleInGroups(chosen.value, (sourceItem: EditorSupportedTypes) => genericModel.merge(sourceItem, mergeTarget).then(() => {
            updatedItems.value.push(sourceItem)

            if (automate.value && Object.prototype.hasOwnProperty.call(sourceItem, 'name') && Object.prototype.hasOwnProperty.call(mergeTarget, 'name')) {
                let automation = {
                    name: `${t('Merge')} ${(sourceItem as any).name} -> ${(mergeTarget as any).name}`.substring(0, 128),
                    param1: (sourceItem as any).name,
                    param2: (mergeTarget as any).name,
                    type: genericModel.model.mergeAutomation
                } as Automation
                return api.apiAutomationCreate({automation: automation}).catch(err => {
                    useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
                })
            }
        }).catch(() => {
            failedItems.value.push(sourceItem)
        })).then(() => {
            loading.value = false
            emit('change')
        })
    }
}

</script>


<style scoped>

</style>