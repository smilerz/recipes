<template>
    <!-- opens from the tab it sits in (activator="parent"), not from the tab itself: the tab opens its own view -->
    <v-menu activator="parent" :close-on-content-click="!multiple">
        <v-list density="compact">
            <v-list-item :active="selectedIds.length === 0" @click="emit('select', [])">
                {{ $t('SelectNone') }}
            </v-list-item>
            <v-list-item v-for="item in items" :key="item.id" :active="selectedIds.includes(item.id)" :prepend-icon="multiple ? (selectedIds.includes(item.id) ? 'fa-solid fa-square-check' : 'fa-regular fa-square') : undefined"
                         @click="pick(item.id)">
                {{ item.name }}
            </v-list-item>
            <template v-if="createRoute">
                <v-divider></v-divider>
                <v-list-item prepend-icon="$create" :to="createRoute">{{ $t('Create') }}</v-list-item>
            </template>
        </v-list>
    </v-menu>
</template>

<script setup lang="ts">
/**
 * The dropdown on a tab that chooses what the tab is about (which supermarket, which shopping lists): the first item chooses none,
 * then one item per choice. With `multiple` an item is added to or removed from what is chosen and the menu stays open.
 */
import type {RouteLocationRaw} from 'vue-router'

const props = defineProps<{
    items: {id: number, name: string}[]
    selectedIds: number[]
    multiple?: boolean
    createRoute?: RouteLocationRaw
}>()

const emit = defineEmits<{
    select: [ids: number[]]
}>()

function pick(id: number) {
    if (!props.multiple) {
        emit('select', [id])
        return
    }
    emit('select', props.selectedIds.includes(id) ? props.selectedIds.filter(i => i !== id) : [...props.selectedIds, id])
}
</script>
