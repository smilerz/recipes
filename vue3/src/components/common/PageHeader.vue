<template>
    <scroll-chrome-bar edge="top" tone="background" :active="!expanded && (counts() || pageTopBars === 0)" :counts="counts()" :yields="!counts()">
        <div class="d-flex flex-column w-100">
            <v-card v-if="!noHeader" flat rounded="0" class="border-b">
                <page-column :span="span">
                <slot name="header">
                    <v-card-text class="d-flex align-center ga-2 py-2 px-0">
                        <v-btn v-if="hasBack" data-test="page-back" variant="flat" prepend-icon="fa-solid fa-arrow-left" @click="goBack">{{ $t('Back') }}</v-btn>
                        <div v-if="title || icon" data-test="page-title" class="d-flex align-center ms-2 flex-grow-1 text-truncate" :class="{'justify-end': hasBack}">
                            <v-icon v-if="icon" :icon="icon" size="small" class="me-2"></v-icon>
                            <div class="text-truncate">
                                <div class="text-title-medium font-weight-medium text-truncate">{{ title }}</div>
                                <div v-if="subTitle" class="text-body-small text-medium-emphasis text-truncate">{{ subTitle }}</div>
                            </div>
                        </div>
                        <v-spacer v-if="!(title || icon)"></v-spacer>
                        <slot name="actions"></slot>
                    </v-card-text>
                    <!-- the description opens under the title row, which stays as it is: its controls do not move -->
                    <v-card-text v-if="expanded" data-test="page-description" class="pt-0 pb-3 px-0 text-body-medium text-medium-emphasis">
                        <slot name="description"></slot>
                    </v-card-text>
                    <slot name="extra"></slot>
                </slot>
                </page-column>
            </v-card>
            <page-column v-if="pinned()" :span="span">
            <div class="d-flex flex-column ga-1 py-1">
                <slot name="search"></slot>
                <slot name="toolbar"></slot>
                <slot name="chips"></slot>
            </div>
            </page-column>
        </div>
    </scroll-chrome-bar>
</template>

<script setup lang="ts">
/**
 * What a page's head looks like (a band across the screen, as DialogShell's header is for a dialog): Back, the icon, the title and subtitle, the page's actions
 * (`actions`; `extra` for what belongs under the title row in the same card), and under them a search (`search`), a toolbar (`toolbar`) and the active filter chips (`chips`). `header` replaces the
 * title row where the page has something else to show there (a selection bar).
 *
 * The head is one bar on the page background. With a search, a toolbar, chips or actions it counts: it is pinned under the app bar and on
 * mobile steps aside with the other bars as the page scrolls (see ScrollChromeBar). With only a title and Back it does not count: it
 * scrolls away with the page unless another bar of the page does. Where the page has another bar at the top (Save All, the way back to the
 * settings menu), such a head is no bar at all, so the two do not lie on top of each other.
 */
import {computed, useSlots} from 'vue'
import {BOTTOM_NAV_PAGES, currentPageName} from '@/utils/bottom_nav'
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'
import PageColumn from '@/components/common/PageColumn.vue'
import {pageTopBars} from '@/composables/useScrollChrome'

const props = withDefaults(defineProps<{
    /** the page's title; a page whose content below carries its own (an editor) gives none, and the head is only Back and its actions */
    title?: string
    icon?: string
    subTitle?: string
    /** the Back button. Left unset, a page with a button of its own in the bottom bar has none and every other page does */
    showBack?: boolean
    /** the page shows its title elsewhere (an open description card), so only what is under the title row is here */
    noHeader?: boolean
    /** open: the head also shows the page's description (the `description` slot) and scrolls away with the page instead of pinning */
    expanded?: boolean
    /** the columns the page's content is in (the props of its v-col, e.g. {md: 8}): what is in the head lines up with it */
    span?: Record<string, string | number>
}>(), {
    showBack: undefined,
    noHeader: false,
    expanded: false,
})

/** Back is the browser's back: the same as the router's go(-1), without a router needed */
function goBack() {
    window.history.go(-1)
}
const hasBack = computed(() => props.showBack ?? !BOTTOM_NAV_PAGES.some(page => page.route === currentPageName.value))
const slots = useSlots()
// read at every render: a page can give or take a slot (the chips) while it is shown
const pinned = () => !!(slots.search || slots.toolbar || slots.chips)
const counts = () => pinned() || (!props.noHeader && !!slots.actions)
</script>
