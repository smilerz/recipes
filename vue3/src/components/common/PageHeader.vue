<template>
    <scroll-chrome-bar edge="top" tone="background" :active="pinned()">
        <component :is="contained ? VContainer : 'div'" class="d-flex flex-column ga-2 py-2">
            <slot v-if="!noHeader" name="header">
                <v-card>
                    <v-card-text class="d-flex align-center ga-2 py-2">
                        <v-btn v-if="showBack" data-test="page-back" variant="flat" prepend-icon="fa-solid fa-arrow-left" @click="goBack">{{ $t('Back') }}</v-btn>
                        <div v-if="title || icon" data-test="page-title" class="d-flex align-center ms-2 flex-grow-1 text-truncate">
                            <v-icon v-if="icon" :icon="icon" size="small" class="me-2"></v-icon>
                            <div class="text-truncate">
                                <div class="text-title-medium font-weight-medium text-truncate">{{ title }}</div>
                                <div v-if="subTitle" class="text-body-small text-medium-emphasis text-truncate">{{ subTitle }}</div>
                            </div>
                        </div>
                        <v-spacer v-if="!(title || icon)"></v-spacer>
                        <slot name="actions"></slot>
                    </v-card-text>
                    <slot name="extra"></slot>
                </v-card>
            </slot>
            <slot name="search"></slot>
            <slot name="toolbar"></slot>
            <slot name="chips"></slot>
        </component>
    </scroll-chrome-bar>
</template>

<script setup lang="ts">
/**
 * What a page's head looks like, as DialogShell's header is for a dialog: Back, the icon, the title and subtitle, the page's actions
 * (`actions`; `extra` for what belongs under the title row in the same card), and under them a search (`search`), a toolbar (`toolbar`) and the active filter chips (`chips`). `header` replaces the
 * title row where the page has something else to show there (a selection bar).
 *
 * With a search, a toolbar or chips the whole head is one bar on the page background, pinned under the app bar: on mobile it steps aside
 * while the page scrolls down and is back on the first scroll up (see ScrollChromeBar). With only a title it is a plain header that
 * scrolls away with the page.
 */
import {useSlots} from 'vue'
import {VContainer} from 'vuetify/components'
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'

withDefaults(defineProps<{
    /** the page's title; a page whose content below carries its own (an editor) gives none, and the head is only Back and its actions */
    title?: string
    icon?: string
    subTitle?: string
    /** the Back button; a page with nothing to go back to hides it */
    showBack?: boolean
    /** the page shows its title elsewhere (an open description card), so only what is under the title row is here */
    noHeader?: boolean
    /** the head brings its own page-width container: for a page whose content is several containers side by side, so the bar can span the page */
    contained?: boolean
}>(), {
    showBack: true,
    noHeader: false,
    contained: false,
})

/** Back is the browser's back: the same as the router's go(-1), without a router needed */
function goBack() {
    window.history.go(-1)
}
const slots = useSlots()
// read at every render: a page can give or take a slot (the chips) while it is shown
const pinned = () => !!(slots.search || slots.toolbar || slots.chips)
</script>
