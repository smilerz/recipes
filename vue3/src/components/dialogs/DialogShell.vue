<template>
    <component :is="props.sheet ? VBottomSheet : VDialog" v-model="dialog" v-bind="$attrs">
        <v-card ref="card" :loading="props.loading">
            <v-closable-card-title scroll-aware v-model="dialog" :title="props.title" :icon="props.icon" :sub-title="props.subTitle" :hide-close="props.hideClose">
                <template #content v-if="$slots.title">
                    <slot name="title"></slot>
                </template>
                <template #toolbar v-if="$slots.toolbar">
                    <slot name="toolbar"></slot>
                </template>
            </v-closable-card-title>
            <v-divider></v-divider>

            <v-card-text :class="{'pa-0': props.flush}">
                <slot></slot>
            </v-card-text>

            <dialog-actions v-if="$slots.actions">
                <slot name="actions"></slot>
            </dialog-actions>
        </v-card>
    </component>
</template>

<script setup lang="ts">
import {VBottomSheet, VDialog} from 'vuetify/components'
/**
 * The container for a standard dialog: it owns the v-dialog and its card, a header (title, icon, close), the body and an optional footer.
 * A dialog supplies only its content (default slot) and its buttons (`actions` slot); tabs or a search box that belong to the header go in the
 * `toolbar` slot, under the title in the same bar.
 *
 * The card is what scrolls, and the shell hands it to the header and footer bars, which pin to it and, on mobile, step aside while the
 * content scrolls (see ScrollChromeBar). Everything else a v-dialog takes (activator, max-width, persistent, ...) is passed through.
 */
import {computed, provide, ref, useAttrs} from 'vue'
import VClosableCardTitle from '@/components/dialogs/VClosableCardTitle.vue'
import DialogActions from '@/components/dialogs/DialogActions.vue'
import {SCROLL_CHROME_SCROLLER_KEY} from '@/composables/useScrollChrome'

// the options of the v-dialog go on the dialog, not on the shell's root
defineOptions({inheritAttrs: false})

const props = defineProps({
    title: {type: String, default: ''},
    icon: {type: String, default: ''},
    subTitle: {type: String, default: ''},
    hideClose: {type: Boolean, default: false},
    loading: {type: Boolean, default: false},
    // full-bleed content (a preview, a help page) that brings its own spacing
    flush: {type: Boolean, default: false},
    /** a bottom sheet instead of a dialog: the same header, body and footer, sliding up from the bottom */
    sheet: {type: Boolean, default: false},
})

const dialog = defineModel<boolean>({default: false})

// a scrollable dialog scrolls its body, not its card, which the bars follow: they would silently do nothing
if (import.meta.env.DEV && useAttrs().scrollable !== undefined) {
    console.warn('DialogShell: a scrollable dialog scrolls its body, so the header and footer bars of the shell do nothing; keep the dialog\'s own card for now')
}

// the card only exists while the dialog is open, so the bars inside it are handed it as soon as it is there
const card = ref<{ $el: HTMLElement } | null>(null)
provide(SCROLL_CHROME_SCROLLER_KEY, computed(() => card.value?.$el ?? null))
</script>
