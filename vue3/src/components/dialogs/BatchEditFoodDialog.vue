<template>
    <batch-action-dialog v-model="dialog" :dirty="dirty" max-width="1200px" :activator="props.activator" :icon="TFood.icon" :title="$t('BatchEdit')" :sub-title="$t('BatchEditUpdatingItemsCount', {type: $t('Foods'), count: updateItems.length})" :submit="batchUpdateFoods" :submit-disabled="updateItems.length < 1" @change="emit('change')">

        <v-form>
            <v-row>
                <v-col cols="12" md="6">
                    <v-card :title="$t('Miscellaneous')" prepend-icon="fa-solid fa-list" variant="flat">
                        <v-card-text>
                            <model-select model="SupermarketCategory" v-model="batchUpdateRequest.foodBatchUpdate.category" :object="false" allow-create mode="single">
                            </model-select>

                            <v-select :items="boolUpdateOptions" :label="$t('Ignore_Shopping')" clearable v-model="batchUpdateRequest.foodBatchUpdate.ignoreShopping"></v-select>
                            <v-select :items="boolUpdateOptions" :label="$t('OnHand')" clearable v-model="batchUpdateRequest.foodBatchUpdate.onHand"></v-select>

                            <v-spacer></v-spacer>
                            <v-label :text="$t('Substitutes')"></v-label>
                            <model-select model="Food" v-model="batchUpdateRequest.foodBatchUpdate.substituteAdd" :object="false" allow-create mode="tags">
                                <template #prepend>
                                    <v-icon icon="fa-solid fa-add"></v-icon>
                                </template>
                            </model-select>
                            <model-select model="Food" v-model="batchUpdateRequest.foodBatchUpdate.substituteRemove" :object="false" allow-create mode="tags">
                                <template #prepend>
                                    <v-icon icon="fa-solid fa-minus"></v-icon>
                                </template>
                            </model-select>
                            <model-select model="Food" v-model="batchUpdateRequest.foodBatchUpdate.substituteSet" :object="false" allow-create mode="tags">
                                <template #prepend>
                                    <v-icon icon="fa-solid fa-equals"></v-icon>
                                </template>
                            </model-select>
                            <v-checkbox :label="$t('RemoveAllType', {type: $t('Substitutes')})" hide-details
                                        v-model="batchUpdateRequest.foodBatchUpdate.substituteRemoveAll"></v-checkbox>

                            <v-select :items="boolUpdateOptions" :label="$t('substitute_siblings')" clearable v-model="batchUpdateRequest.foodBatchUpdate.substituteSiblings"></v-select>
                            <v-select :items="boolUpdateOptions" :label="$t('substitute_children')" clearable v-model="batchUpdateRequest.foodBatchUpdate.substituteChildren"></v-select>

                        </v-card-text>
                    </v-card>
                </v-col>

                <v-col cols="12" md="6">
                    <v-card :title="$t('Hierarchy')" prepend-icon="fa-solid fa-folder-tree" variant="flat">
                        <v-card-text>
                            <model-select model="Food" :label="$t('Parent')" :object="false" allow-create can-clear v-model="batchUpdateRequest.foodBatchUpdate.parentSet">
                                <template #prepend>
                                    <v-icon icon="fa-solid fa-equals"></v-icon>
                                </template>
                            </model-select>

                            <v-select :items="boolUpdateOptions" :label="$t('RemoveParent')" clearable v-model="batchUpdateRequest.foodBatchUpdate.parentRemove"></v-select>

                            <v-spacer></v-spacer>

                            <v-label :text="$t('InheritFields')"></v-label>
                            <model-select model="FoodInheritField" v-model="batchUpdateRequest.foodBatchUpdate.inheritFieldsAdd" :object="false" allow-create mode="tags">
                                <template #prepend>
                                    <v-icon icon="fa-solid fa-add"></v-icon>
                                </template>
                            </model-select>
                            <model-select model="FoodInheritField" v-model="batchUpdateRequest.foodBatchUpdate.inheritFieldsRemove" :object="false" allow-create mode="tags">
                                <template #prepend>
                                    <v-icon icon="fa-solid fa-minus"></v-icon>
                                </template>
                            </model-select>
                            <model-select model="FoodInheritField" v-model="batchUpdateRequest.foodBatchUpdate.inheritFieldsSet" :object="false" allow-create mode="tags">
                                <template #prepend>
                                    <v-icon icon="fa-solid fa-equals"></v-icon>
                                </template>
                            </model-select>
                            <v-checkbox :label="$t('RemoveAllType', {type: $t('InheritFields')})" hide-details
                                        v-model="batchUpdateRequest.foodBatchUpdate.inheritFieldsRemoveAll"></v-checkbox>

                            <v-spacer></v-spacer>
                            <v-label :text="$t('ChildInheritFields')"></v-label>

                            <model-select model="FoodInheritField" v-model="batchUpdateRequest.foodBatchUpdate.childInheritFieldsAdd" :object="false" allow-create mode="tags">
                                <template #prepend>
                                    <v-icon icon="fa-solid fa-add"></v-icon>
                                </template>
                            </model-select>
                            <model-select model="FoodInheritField" v-model="batchUpdateRequest.foodBatchUpdate.childInheritFieldsRemove" :object="false" allow-create mode="tags">
                                <template #prepend>
                                    <v-icon icon="fa-solid fa-minus"></v-icon>
                                </template>
                            </model-select>
                            <model-select model="FoodInheritField" v-model="batchUpdateRequest.foodBatchUpdate.childInheritFieldsSet" :object="false" allow-create mode="tags">
                                <template #prepend>
                                    <v-icon icon="fa-solid fa-equals"></v-icon>
                                </template>
                            </model-select>
                            <v-checkbox :label="$t('RemoveAllType', {type: $t('ChildInheritFields')})" hide-details
                                        v-model="batchUpdateRequest.foodBatchUpdate.childInheritFieldsRemoveAll"></v-checkbox>

                        </v-card-text>
                    </v-card>
                </v-col>

            </v-row>

        </v-form>
    </batch-action-dialog>
</template>

<script setup lang="ts">

import {onMounted, PropType, ref, watch} from "vue";
import {EditorSupportedModels, EditorSupportedTypes, getGenericModelFromString, TFood, TKeyword, TRecipe} from "@/types/Models.ts";
import BatchActionDialog from '@/components/dialogs/BatchActionDialog.vue'
import {useUnsavedInput} from '@/composables/useUnsavedInput'
import {useI18n} from "vue-i18n";
import {ApiFoodBatchUpdateUpdateRequest, ApiRecipeBatchUpdateUpdateRequest, Food, Recipe, RecipeOverview} from "@/openapi";
import {api} from "@/api/client";
import ModelSelect from "@/components/inputs/ModelSelect.vue";

const emit = defineEmits(['change'])

const props = defineProps({
    items: {type: Array as PropType<Array<Food>>, required: true},
    activator: {type: String, default: 'parent'},
})

const {t} = useI18n()

const dialog = defineModel<boolean>({default: false})

const updateItems = ref([] as Food[])
const batchUpdateRequest = ref({foodBatchUpdate: {}} as ApiFoodBatchUpdateUpdateRequest)

const {dirty} = useUnsavedInput(dialog, () => batchUpdateRequest.value.foodBatchUpdate)

const boolUpdateOptions = ref([
    {value: true, title: t('Yes')},
    {value: false, title: t('No')},
])

/**
 * copy prop when dialog opens so that items remain when parent is updated after change is emitted
 */
watch(dialog, (newValue, oldValue) => {
    if (!oldValue && newValue && props.items != undefined) {
        // what was set for the last batch is not meant for this one
        batchUpdateRequest.value = {foodBatchUpdate: {foods: props.items.flatMap(r => r.id!)}} as ApiFoodBatchUpdateUpdateRequest
        updateItems.value = JSON.parse(JSON.stringify(props.items))
    }
})

/**
 * the batch request, run by BatchActionDialog
 */
function batchUpdateFoods() {
    return api().apiFoodBatchUpdateUpdate(batchUpdateRequest.value)
}

</script>


<style scoped>

</style>