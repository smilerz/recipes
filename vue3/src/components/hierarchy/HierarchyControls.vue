<template>
    <div class="pa-4">
        <!-- Parent + Remove Parent (tightly grouped) -->
        <v-label class="text-label-medium text-uppercase text-medium-emphasis d-block mb-2">
            {{ $t('Parent') }}
        </v-label>
        <model-select
            :model="model"
            v-model="setParentObj"
            allow-create
            :disabled="operating"
            density="compact"
            hide-details
        >
            <template #append>
                <v-btn
                    color="primary"
                    icon="$save"
                    size="small"
                    :disabled="!setParentObj || operating"
                    :aria-label="$t('Save')" :title="$t('Save')"
                    @click="onSetParent"
                />
            </template>
        </model-select>
        <v-btn
            color="warning"
            variant="outlined"
            prepend-icon="fa-solid fa-link-slash"
            size="small"
            class="mt-1 mb-6"
            style="width: calc(100% - 56px);"
            :disabled="operating"
            data-testid="remove-parent-btn"
            @click="askRemoveParent()"
        >
            {{ $t('RemoveParent') }}
        </v-btn>

        <!-- Add Child -->
        <v-label class="text-label-medium text-uppercase text-medium-emphasis d-block mb-2">
            {{ $t('AddChild') }}
        </v-label>
        <model-select
            :model="model"
            v-model="addChildObj"
            allow-create
            :disabled="operating"
            density="compact"
            class="mb-6"
        >
            <template #append>
                <v-btn
                    color="primary"
                    icon="$save"
                    size="small"
                    :disabled="!addChildObj || operating"
                    :aria-label="$t('Save')" :title="$t('Save')"
                    @click="onAddChild"
                />
            </template>
        </model-select>

        <!-- Merge -->
        <v-label class="text-label-medium text-uppercase text-medium-emphasis d-block mb-2">
            {{ $t('Merge') }}
        </v-label>
        <model-select
            :model="model"
            v-model="mergeTargetObj"
            :disabled="operating"
            density="compact"
            class="mb-6"
        >
            <template #append>
                <v-btn
                    color="error"
                    variant="tonal"
                    icon="$save"
                    size="small"
                    :disabled="!mergeTargetObj || operating"
                    :aria-label="$t('Merge')" :title="$t('Merge')"
                    @click="askMerge()"
                />
            </template>
        </model-select>

        <!-- Navigation -->
        <div class="d-flex ga-2">
            <v-btn
                v-if="selectedItem.id !== editingItem.id"
                variant="tonal"
                prepend-icon="$edit"
                class="flex-1-1-0"
                :disabled="operating"
                :to="{ name: 'ModelEditPage', params: { model: model, id: selectedItem.id } }"
            >
                {{ $t('Edit') }}
            </v-btn>

            <v-btn
                v-if="searchLink"
                variant="tonal"
                prepend-icon="$search"
                class="flex-1-1-0"
                :to="searchLink"
                target="_blank"
            >
                {{ $t('Recipes') }}
            </v-btn>
        </div>

        <action-confirm-dialog ref="confirmDialog"></action-confirm-dialog>
    </div>
</template>

<script setup lang="ts">
import {ref, computed, watch} from "vue"
import type {EditorSupportedTypes, EditorSupportedModels} from "@/types/Models"
import ModelSelect from "@/components/inputs/ModelSelect.vue"
import ActionConfirmDialog from "@/components/dialogs/ActionConfirmDialog.vue"
import {useI18n} from "vue-i18n"

const props = defineProps<{
    selectedItem: EditorSupportedTypes
    editingItem: EditorSupportedTypes
    model: EditorSupportedModels
    operating: boolean
    currentParent?: EditorSupportedTypes | null
}>()

const emit = defineEmits<{
    addChild: [child: EditorSupportedTypes]
    setParent: [parent: EditorSupportedTypes]
    merge: [target: EditorSupportedTypes]
    removeParent: []
}>()

const addChildObj = ref<EditorSupportedTypes | undefined>(undefined)
const setParentObj = ref<EditorSupportedTypes | undefined>(props.currentParent ?? undefined)
watch(() => props.selectedItem?.id, () => {
    setParentObj.value = props.currentParent ?? undefined
})
const mergeTargetObj = ref<EditorSupportedTypes | undefined>(undefined)
const {t} = useI18n()
const confirmDialog = ref<InstanceType<typeof ActionConfirmDialog> | null>(null)

async function askRemoveParent() {
    const confirmed = await confirmDialog.value?.open({title: t('RemoveParent'), message: t('confirm_remove_parent'), confirmLabel: t('RemoveParent'), confirmColor: 'warning'})
    if (confirmed) emit('removeParent')
}

async function askMerge() {
    const confirmed = await confirmDialog.value?.open({title: t('Merge'), message: t('confirm_merge'), confirmLabel: t('Merge'), confirmColor: 'error'})
    if (confirmed) onMerge()
}

const searchLink = computed(() => {
    if (props.model === 'Keyword') {
        return {name: 'SearchPage', query: {keywords: props.selectedItem.id!}}
    } else if (props.model === 'Food') {
        return {name: 'SearchPage', query: {foods: props.selectedItem.id!}}
    }
    return undefined
})

function onAddChild() {
    if (addChildObj.value) {
        emit('addChild', addChildObj.value)
        addChildObj.value = undefined
    }
}

function onSetParent() {
    if (setParentObj.value) {
        emit('setParent', setParentObj.value)
        setParentObj.value = undefined
    }
}

function onMerge() {
    if (mergeTargetObj.value) {
        emit('merge', mergeTargetObj.value)
        mergeTargetObj.value = undefined
    }
}

</script>
