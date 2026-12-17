<template>
    <scroll-chrome-bar v-if="itemsLength > 0" edge="bottom" :tone="pinned ? 'surface' : 'background'" :active="pinned">
        <div class="d-flex align-center justify-center py-1" :class="{'w-100 border-t': pinned}" data-test="pagination-bar">
            <v-btn data-test="page-first" icon="$first" variant="text" size="small" :disabled="page <= 1" :aria-label="$t('First')" :title="$t('First')" @click="go(1)"></v-btn>
            <v-btn data-test="page-prev" icon="$prev" variant="text" size="small" :disabled="page <= 1" :aria-label="$t('Previous')" :title="$t('Previous')" @click="go(page - 1)"></v-btn>
            <span class="px-3 text-no-wrap text-body-medium" data-test="page-range">{{ range }}</span>
            <v-btn data-test="page-next" icon="$next" variant="text" size="small" :disabled="page >= totalPages" :aria-label="$t('Next')" :title="$t('Next')" @click="go(page + 1)"></v-btn>
            <v-btn data-test="page-last" icon="$last" variant="text" size="small" :disabled="page >= totalPages" :aria-label="$t('Last')" :title="$t('Last')" @click="go(totalPages)"></v-btn>
            <v-select v-if="pageSize != null" data-test="page-size" class="page-size ms-2" :model-value="pageSize" :items="PAGE_SIZE_OPTIONS" density="compact"
                      hide-details :aria-label="$t('Items_per_page')" :title="$t('Items_per_page')"
                      @update:model-value="emit('update:pageSize', $event)"></v-select>
        </div>
    </scroll-chrome-bar>
</template>

<script setup lang="ts">
/**
 * How a list pages: first, previous, the range of the items on the page and their total ("51-100 / 2851"), next, last. The range says
 * which items are on the page whatever the page size is, so there are no page numbers. It is an action bar: pinned to the bottom of the
 * page and, on mobile, collapsed while the page scrolls down and back on the first scroll up (see ScrollChromeBar). A page with no settings
 * panel gives it its `pageSize` and the bar has a small control to change it.
 */
import {computed} from 'vue'
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'
import {PAGE_SIZE_OPTIONS} from '@/composables/usePageSize'

const props = withDefaults(defineProps<{
    page: number
    itemsLength: number
    itemsPerPage: number
    /** the page size, for a page with no settings panel to choose it in: the bar then has a small control for it */
    pageSize?: number
    /** pinned to the bottom of the page and following the scroll; false for a page with several tables, where each pages in place */
    pinned?: boolean
}>(), {
    pinned: true,
})

const emit = defineEmits<{
    'update:page': [page: number]
    'update:pageSize': [size: number]
}>()

const totalPages = computed(() => (props.itemsPerPage > 0 ? Math.max(1, Math.ceil(props.itemsLength / props.itemsPerPage)) : 1))

const range = computed(() => {
    const start = (props.page - 1) * props.itemsPerPage + 1
    const end = Math.min(props.page * props.itemsPerPage, props.itemsLength)
    return `${start}-${end} / ${props.itemsLength}`
})

function go(target: number) {
    emit('update:page', Math.min(Math.max(target, 1), totalPages.value))
}
</script>

<style scoped>
.page-size {
    flex: 0 0 96px;
}
</style>
