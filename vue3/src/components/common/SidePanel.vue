<template>
    <v-navigation-drawer
        v-if="!asSheet"
        v-bind="$attrs"
        v-model="open"
        location="right"
        :width="props.width"
        :permanent="pinned && open"
        :temporary="!pinned"
        disable-resize-watcher
        disable-route-watcher
    >
        <v-toolbar density="compact" flat>
            <v-icon v-if="props.icon" :icon="props.icon" size="small" class="ms-4"></v-icon>
            <v-toolbar-title v-if="props.title" class="ms-2">{{ props.title }}</v-toolbar-title>
            <v-spacer v-else></v-spacer>
            <slot name="header-actions"></slot>
            <v-btn v-if="props.pinnable" icon variant="plain" size="small" :aria-label="pinned ? $t('Unpin') : $t('Pin')" @click="pinned = !pinned">
                <v-icon :class="{'fa-rotate-90': !pinned}">fa-solid fa-thumbtack</v-icon>
                <v-tooltip activator="parent" :text="pinned ? $t('UnpinPanel') : $t('PinPanel')" location="bottom" :open-delay="400"/>
            </v-btn>
            <v-btn icon="$close" variant="plain" size="small" :aria-label="$t('Close')" :title="$t('Close')" @click="close"/>
        </v-toolbar>
        <slot name="toolbar"></slot>
        <v-divider></v-divider>
        <slot></slot>
    </v-navigation-drawer>

    <dialog-shell v-else v-model="open" :dirty="false" sheet flush dismiss="none" max-height="75vh" :title="props.title" :icon="props.icon">
        <template #title v-if="$slots['header-actions'] || tabsAreTheHeader">
            <slot v-if="tabsAreTheHeader" name="toolbar"></slot>
            <div v-else class="d-flex align-center flex-grow-1">
                <v-icon v-if="props.icon" start size="small" :icon="props.icon"></v-icon>
                <span class="text-title-medium text-truncate">{{ props.title }}</span>
                <v-spacer></v-spacer>
                <slot name="header-actions"></slot>
            </div>
        </template>
        <template #toolbar v-if="$slots.toolbar && !tabsAreTheHeader">
            <slot name="toolbar"></slot>
        </template>
        <slot></slot>
        <template #actions-start v-if="$slots['footer-start']">
            <slot name="footer-start"></slot>
        </template>
        <template #actions v-if="$slots.footer">
            <slot name="footer"></slot>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">
/**
 * The one panel beside a page: a drawer on the right on a desktop, the dialog shell's bottom sheet on a phone (or always, with use-sheet).
 * Neither a resize nor a route change closes it: filters write to the route on every change. Closing it also unpins it, so a pin is never
 * left on a closed panel with no way to reach it. The footer slots are the sheet's: a drawer has no footer.
 */
import {computed, useSlots} from 'vue'
import {useDisplay} from 'vuetify'
import DialogShell from '@/components/dialogs/DialogShell.vue'

// a class or other attribute is the drawer's
defineOptions({inheritAttrs: false})

const props = defineProps({
    title: {type: String, default: ''},
    icon: {type: String, default: ''},
    width: {type: Number, default: 320},
    pinnable: {type: Boolean, default: false},
    useSheet: {type: Boolean, default: false},
})

const open = defineModel<boolean>({default: false})
const pinned = defineModel<boolean>('pinned', {default: false})

const {mobile} = useDisplay()
const asSheet = computed(() => mobile.value || props.useSheet)

const slots = useSlots()
const tabsAreTheHeader = computed(() => !props.title && !!slots.toolbar)

function close() {
    open.value = false
    if (pinned.value) pinned.value = false
}
</script>
