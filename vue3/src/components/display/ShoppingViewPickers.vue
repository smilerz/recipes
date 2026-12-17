<template>
    <div class="d-flex align-center ga-2 mb-1" :style="{minWidth: 0, maxWidth: mobile ? undefined : '560px'}" data-test="shopping-view-pickers">
        <!-- the supermarket orders the categories as the shop is walked; the lists (one or several) say which items are shown -->
        <model-select
            model="Supermarket"
            :model-value="supermarket"
            @update:model-value="emit('update:supermarket', $event ?? null)"
            :object="false"
            :label="$t('Supermarket')"
            density="compact"
            mode="single"
            :can-clear="true"
            :search-on-load="true"
            hide-details
            style="min-width: 0; flex: 1 1 0"
        />
        <model-select
            model="ShoppingList"
            :model-value="lists"
            @update:model-value="emit('update:lists', $event ?? [])"
            :object="false"
            :label="$t('ShoppingList')"
            density="compact"
            mode="tags"
            :can-clear="true"
            :search-on-load="true"
            hide-details
            style="min-width: 0; flex: 1 1 0"
        />
    </div>
</template>

<script setup lang="ts">
/**
 * The two controls that decide which list you are looking at, always visible above the list's search: the supermarket and the shopping lists.
 * They are not filters of the panel (a filter narrows what is shown, these choose the list), so Reset does not clear them.
 */
import {useDisplay} from 'vuetify'
import ModelSelect from '@/components/inputs/ModelSelect.vue'

defineProps<{
    supermarket: number | null
    lists: number[]
}>()

const emit = defineEmits<{
    'update:supermarket': [id: number | null]
    'update:lists': [ids: number[]]
}>()

const {mobile} = useDisplay()
</script>
