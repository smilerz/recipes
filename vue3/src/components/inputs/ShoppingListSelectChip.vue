<template>
    <!-- a menu row (icon, label, caret) where it sits among other rows, a chip everywhere else -->
    <component :is="row ? VListItem : VChip" v-bind="shape">
        <template v-if="selectedListIds.length > 0">
            {{ chosenNames }}
        </template>
        <template v-else>{{ $t('List') }}</template>

        <tab-switch-menu :items="shoppingLists.map(sl => ({id: sl.id!, name: sl.name ?? ''}))" :selected-ids="selectedListIds" :clear-label="$t('All')" multiple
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
    </component>
</template>

<script setup lang="ts">
import {computed, PropType, watch} from "vue";
import {VChip, VListItem} from "vuetify/components";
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

const shape = computed(() => ({
    prependIcon: TShoppingList.icon,
    appendIcon: 'fa-solid fa-caret-down',
    ...(props.row ? {} : {label: true, size: 'small' as const, class: 'ms-1', variant: 'outlined' as const, color: selectedListIds.value.length == 0 ? '' : 'secondary'}),
}))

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
