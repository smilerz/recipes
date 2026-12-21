<template>
    <!-- a menu row (icon, label, caret) where it sits among other rows, a chip everywhere else -->
    <v-list-item v-if="row" :prepend-icon="TShoppingList.icon" append-icon="fa-solid fa-caret-down"
                 :title="selectedListIds.length > 0 ? chosenNames : $t('List')">
        <tab-switch-menu :items="shoppingLists.map(sl => ({id: sl.id!, name: sl.name ?? ''}))" :selected-ids="selectedListIds" clear-label="All" multiple
                         @select="ids => selectedListIds = ids">
            <template #footer="{close}">
                <template v-if="!hideCreate || showUpdate">
                    <v-divider></v-divider>
                    <v-list-item prepend-icon="$create" link v-if="!hideCreate">
                        {{ $t('Create') }}
                        <model-edit-dialog activator="parent" @delete="emit('refresh')" @create="emit('refresh')" @save="emit('refresh')"
                                           model="ShoppingList"></model-edit-dialog>
                    </v-list-item>
                    <v-list-item v-if="showUpdate" prepend-icon="$save" @click="triggerUpdate(close)">
                        {{ $t('Update') }}
                    </v-list-item>
                </template>
            </template>
        </tab-switch-menu>
    </v-list-item>
    <v-chip v-else label size="small" class="ms-1" variant="outlined"
            :color="(selectedListIds.length == 0 ? '' : 'secondary')" :prepend-icon="TShoppingList.icon"
            append-icon="fa-solid fa-caret-down">
        <template v-if="selectedListIds.length > 0">
            {{ chosenNames }}
        </template>
        <template v-else>{{ $t('List') }}</template>

        <tab-switch-menu :items="shoppingLists.map(sl => ({id: sl.id!, name: sl.name ?? ''}))" :selected-ids="selectedListIds" clear-label="All" multiple
                         @select="ids => selectedListIds = ids">
            <template #footer="{close}">
                <template v-if="!hideCreate || showUpdate">
                    <v-divider></v-divider>
                    <v-list-item prepend-icon="$create" link v-if="!hideCreate">
                        {{ $t('Create') }}
                        <model-edit-dialog activator="parent" @delete="emit('refresh')" @create="emit('refresh')" @save="emit('refresh')"
                                           model="ShoppingList"></model-edit-dialog>
                    </v-list-item>
                    <v-list-item v-if="showUpdate" prepend-icon="$save" @click="triggerUpdate(close)">
                        {{ $t('Update') }}
                    </v-list-item>
                </template>
            </template>
        </tab-switch-menu>
    </v-chip>
</template>

<script setup lang="ts">
import {computed, PropType, watch} from "vue";
import {ShoppingList} from "@/openapi";
import {TShoppingList} from "@/types/Models.ts";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import TabSwitchMenu from "@/components/display/TabSwitchMenu.vue";

const props = defineProps({
    shoppingLists: {type: Array as PropType<ShoppingList[]>, required: true},
    showUpdate: {type: Boolean, default: false},
    hideCreate: {type: Boolean, default: false},
    row: {type: Boolean, default: false},
})

const emit = defineEmits(['update', 'refresh'])

const selectedLists = defineModel<ShoppingList[]>({default: () => [], required: false})
const selectedListIds = defineModel<number[]>('ids', {default: () => [], required: false})

const chosenNames = computed(() => props.shoppingLists.filter(sl => selectedListIds.value.includes(sl.id!)).map(sl => sl.name).join(', '))

watch(selectedListIds, () => {
    selectedLists.value = props.shoppingLists.filter(sl => selectedListIds.value.includes(sl.id!))
})

function triggerUpdate(close?: () => void) {
    emit('update')
    close?.()
    selectedListIds.value = []
}

</script>
