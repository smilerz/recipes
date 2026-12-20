<template>
    <scroll-chrome-bar edge="bottom">
        <page-column :bare="!page">
        <v-card-actions class="dialog-actions" :class="{'dialog-actions--page': page, 'dialog-actions--compact': compact}">
            <!-- card actions default their buttons to plain text: here every button is filled unless it says otherwise -->
            <v-defaults-provider :defaults="{VBtn: {variant: 'flat'}}">
                <slot></slot>
            </v-defaults-provider>
        </v-card-actions>
        </page-column>
    </scroll-chrome-bar>
</template>

<script setup lang="ts">
defineProps<{
    /** the footer of a page, not of a dialog: its buttons are in the page's container and line up with its content */
    page?: boolean
    /** a bar that takes no more room than its buttons need, for a footer that sits over the content of a page rather than closing a dialog */
    compact?: boolean
}>()

/**
 * The footer of a dialog (Cancel, Save, ...): use it in place of v-card-actions inside a dialog's card. It is pinned to the bottom of
 * the scrolling dialog and, on mobile, collapses to one small button while the content scrolls down (it is always full at the very
 * bottom, so Save is reachable at the end of the content).
 */
import {VDefaultsProvider} from 'vuetify/components'
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'
import PageColumn from '@/components/common/PageColumn.vue'
</script>

<style scoped>
/* the app-wide float-right default for card actions would collapse the bar around it */
.dialog-actions {
    float: none !important;
    justify-content: flex-end;
    gap: 8px;
    /* the shell sets the inset on a card that reaches the bottom of a phone's screen (a sheet, a full-screen dialog); elsewhere it is 0 */
    padding: 16px 24px calc(24px + var(--dialog-bottom-inset, 0px));
}
/* on a page the buttons end at the edge of the page's column, with the content above them */
.dialog-actions--page {
    padding-inline: 0;
}

.dialog-actions--compact {
    padding-block: 8px;
}
</style>
