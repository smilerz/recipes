<template>
    <slot></slot>
    <v-btn v-if="info" data-test="description-toggle" :icon="infoOpen ? 'fa-solid fa-chevron-up' : 'fa-solid fa-circle-info'"
           :aria-label="$t('Description')" :title="$t('Description')" :aria-expanded="infoOpen" variant="plain" size="small" density="comfortable"
           @click="emit('update:infoOpen', !infoOpen)"></v-btn>
    <!-- a page with an add and a menu has one + whose menu starts with Add: not a + and a ⋮ next to each other -->
    <v-menu v-if="create && menu.length">
        <template #activator="{props: activator}">
            <v-btn v-bind="activator" icon="$create" color="success" size="small" data-test="page-create" :aria-label="$t('Add')" :title="$t('Add')"></v-btn>
        </template>
        <v-list density="compact">
            <v-list-item prepend-icon="$create" :title="$t('Add')" data-test="page-menu-add" @click="emit('create')"></v-list-item>
            <template v-for="(item, idx) in menu" :key="'key' in item ? item.key : idx">
                <v-divider v-if="'divider' in item"></v-divider>
                <v-list-item v-else :prepend-icon="item.icon" :title="$t(item.label)" :to="item.to" :data-test="`page-menu-${item.key}`"
                             @click="item.action?.()"></v-list-item>
            </template>
        </v-list>
    </v-menu>
    <slot v-else-if="create" name="create">
        <v-btn icon="$create" color="success" size="small" data-test="page-create" :aria-label="$t('Add')" :title="$t('Add')" @click="emit('create')"></v-btn>
    </slot>
    <v-menu v-else-if="menu.length">
        <template #activator="{props: activator}">
            <v-btn v-bind="activator" icon="$menu" variant="plain" size="small" density="comfortable" data-test="page-more" :aria-label="$t('More')" :title="$t('More')"></v-btn>
        </template>
        <v-list density="compact">
            <template v-for="(item, idx) in menu" :key="'key' in item ? item.key : idx">
                <v-divider v-if="'divider' in item"></v-divider>
                <v-list-item v-else :prepend-icon="item.icon" :title="$t(item.label)" :to="item.to" :data-test="`page-menu-${item.key}`"
                             @click="item.action?.()"></v-list-item>
            </template>
        </v-list>
    </v-menu>
</template>

<script setup lang="ts">
/**
 * The actions at the right of a page's head, the same on every page: the info toggle (opens the page's description under the title,
 * see PageHeader `expanded`) and one button: the + to add, which opens a menu (Add first, then the page's tasks) when the page has a menu,
 * or a ⋮ when it has a menu and nothing to add. A page with its own add control (a model list's create menu) puts it in
 * the `create` slot; its own extra buttons go in the default slot, ahead of these.
 */
import type {RouteLocationRaw} from 'vue-router'

export type PageMenuItem = {key: string, label: string, icon?: string, to?: RouteLocationRaw, action?: () => void} | {divider: true}

withDefaults(defineProps<{
    info?: boolean
    infoOpen?: boolean
    create?: boolean
    menu?: PageMenuItem[]
}>(), {
    menu: () => [],
})

const emit = defineEmits<{
    'update:infoOpen': [open: boolean]
    create: []
}>()
</script>
