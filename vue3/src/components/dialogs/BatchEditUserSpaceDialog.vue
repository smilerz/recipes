<template>
    <batch-action-dialog v-model="dialog" :dirty="dirty" max-width="600px" :activator="props.activator" :title="$t('BatchEdit')" :sub-title="$t('BatchEditUpdatingItemsCount', {type: TUserSpace.localizationKey, count: updateItems.length})" :icon="TUserSpace.icon" :submit="batchUpdateUserSpaces" :submit-disabled="updateItems.length < 1" @change="emit('change')">
        <v-form>
            <v-row>

                <v-col cols="12">

                            <model-select model="Household" v-model="batchUpdateRequest.userSpaceBatchUpdate.household" :object="false" allow-create mode="single">
                            </model-select>

                            <model-select model="Group" v-model="batchUpdateRequest.userSpaceBatchUpdate.groupSet" :object="false" mode="tags">
                                <template #prepend>
                                    <v-icon icon="fa-solid fa-equals"></v-icon>
                                </template>
                            </model-select>

                            <v-spacer class="mt-10"></v-spacer>
                </v-col>

            </v-row>

        </v-form>
    </batch-action-dialog>
</template>

<script setup lang="ts">

import {onMounted, PropType, ref, watch} from "vue";
import {EditorSupportedModels, EditorSupportedTypes, getGenericModelFromString, TFood, TKeyword, TRecipe, TUserSpace} from "@/types/Models.ts";
import BatchActionDialog from '@/components/dialogs/BatchActionDialog.vue'
import {useUnsavedInput} from '@/composables/useUnsavedInput'
import {useI18n} from "vue-i18n";
import {ApiFoodBatchUpdateUpdateRequest, ApiRecipeBatchUpdateUpdateRequest, ApiUserSpaceBatchUpdateUpdateRequest, Food, Recipe, RecipeOverview, UserSpace} from "@/openapi";
import {api} from "@/api/client";
import ModelSelect from "@/components/inputs/ModelSelect.vue";

const emit = defineEmits(['change'])

const props = defineProps({
    items: {type: Array as PropType<Array<UserSpace>>, required: true},
    activator: {type: String, default: 'parent'},
})

const {t} = useI18n()

const dialog = defineModel<boolean>({default: false})

const updateItems = ref([] as UserSpace[])
const batchUpdateRequest = ref({userSpaceBatchUpdate: {}} as ApiUserSpaceBatchUpdateUpdateRequest)

const {dirty} = useUnsavedInput(dialog, () => batchUpdateRequest.value.userSpaceBatchUpdate)


/**
 * copy prop when dialog opens so that items remain when parent is updated after change is emitted
 */
watch(dialog, (newValue, oldValue) => {
    if (!oldValue && newValue && props.items != undefined) {
        // what was set for the last batch is not meant for this one
        batchUpdateRequest.value = {userSpaceBatchUpdate: {userSpaces: props.items.flatMap(r => r.id!)}} as ApiUserSpaceBatchUpdateUpdateRequest
        updateItems.value = JSON.parse(JSON.stringify(props.items))
    }
})

/**
 * the batch request, run by BatchActionDialog
 */
function batchUpdateUserSpaces() {
    return api().apiUserSpaceBatchUpdateUpdate(batchUpdateRequest.value)
}

</script>


<style scoped>

</style>