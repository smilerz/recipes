<template>
    <!-- opens from the tab it sits in (activator="parent"), not from the tab itself: the tab opens its own view -->
    <v-menu v-model="open" activator="parent" :close-on-content-click="!multiple">
        <v-list density="compact">
            <v-list-item :active="selectedIds.length === 0" @click="emit('select', [])">
                {{ $t(clearLabel) }}
            </v-list-item>
            <v-list-item v-for="item in rows" :key="item.id" :active="selectedIds.includes(item.id)" :prepend-icon="multiple ? (selectedIds.includes(item.id) ? 'fa-solid fa-square-check' : 'fa-regular fa-square') : undefined"
                         @click="pick(item.id)">
                {{ item.name }}
            </v-list-item>
            <template v-if="createRoute">
                <v-divider></v-divider>
                <v-list-item prepend-icon="$create" :to="createRoute">{{ $t('Create') }}</v-list-item>
            </template>
            <slot name="footer" :close="() => open = false"></slot>
        </v-list>
    </v-menu>
</template>

<script setup lang="ts">
/**
 * The dropdown on a tab that chooses what the tab is about (which supermarket, which shopping lists): the first item clears the choice
 * (`clearLabel`: All lists, no supermarket), then one item per choice. `noneId` adds a None choice of its own (the entries on no list), which is
 * not the same as clearing. With `multiple` an item is added to or removed from what is chosen and the menu stays open. The `footer` slot adds
 * items below the choices (it is given `close`, for an item that finishes the choosing).
 */
import {computed, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import type {RouteLocationRaw} from 'vue-router'

const props = defineProps<{
    items: {id: number, name: string}[]
    selectedIds: number[]
    /** locale key of the first item, which clears the choice */
    clearLabel: string
    /** the id of a choice of "none" (e.g. -1 for the entries on no list), listed before the others */
    noneId?: number
    multiple?: boolean
    createRoute?: RouteLocationRaw
}>()

const {t} = useI18n()
const open = ref(false)
const rows = computed(() => props.noneId != null ? [{id: props.noneId, name: t('None')}, ...props.items] : props.items)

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
