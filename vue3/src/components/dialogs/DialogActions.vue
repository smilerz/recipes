<template>
    <scroll-chrome-bar edge="bottom">
        <v-card-actions class="dialog-actions page-column">
            <!-- card actions default their buttons to plain text: here every button is filled unless it says otherwise -->
            <v-defaults-provider :defaults="{VBtn: {variant: 'flat'}}">
                <slot></slot>
            </v-defaults-provider>
        </v-card-actions>
    </scroll-chrome-bar>
</template>

<script setup lang="ts">
/**
 * The footer of a dialog (Cancel, Save, ...): use it in place of v-card-actions inside a dialog's card. It is pinned to the bottom of
 * the scrolling dialog and, on mobile, collapses to one small button while the content scrolls down (it is always full at the very
 * bottom, so Save is reachable at the end of the content).
 */
import {VDefaultsProvider} from 'vuetify/components'
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'
</script>

<style scoped>
/* the app-wide float-right default for card actions would collapse the bar around it */
.dialog-actions {
    float: none !important;
    justify-content: flex-end;
    gap: 8px;
    padding: 16px 24px 24px;
}
</style>
