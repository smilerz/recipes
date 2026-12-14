<template>
    <scroll-chrome-bar edge="top" :active="props.scrollAware" :counts="!!$slots.toolbar">
        <v-card-title class="pt-4 pb-3 pl-6 pr-4" v-bind="$attrs">
            <div class="d-flex align-center">
                <!-- flex-grow + min-width:0 lets the title use all space up to the close button's
                     actual width, instead of a fixed 10/2-column split that reserved far more room
                     for the button than it needs and truncated the title prematurely -->
                <div class="flex-grow-1 text-truncate" style="min-width: 0;">
                    <slot name="content">
                        <!-- an alias of the app ('$pantry') is drawn by v-icon, font classes ('fa-solid fa-carrot') as they are -->
                        <v-icon v-if="props.icon.startsWith('$')" :icon="props.icon" size="small" class="me-1"></v-icon>
                        <i :class="props.icon" v-else-if="props.icon != ''"></i>
                        {{ props.title }}
                        <v-card-subtitle class="pa-0" v-if="props.subTitle != ''">{{ props.subTitle }}</v-card-subtitle>
                    </slot>
                </div>
                <v-btn :aria-label="$t('Close')" :title="$t('Close')" class="flex-shrink-0" icon="$close" variant="plain" density="comfortable" @click="model = false; emit('close')" v-if="!props.hideClose"></v-btn>
            </div>
        </v-card-title>
        <!-- tabs or a search box that belong to the header: inside the same bar, so both go away and come back together -->
        <slot name="toolbar"></slot>
    </scroll-chrome-bar>
</template>

<script setup lang="ts">
/**
 * Component used to render a VCardTitle with a "close" button that can either close the model bound dialog given via v-model or
 * emit a close event a parent dialog can listen to
 *
 * Should be used for all dialogs that have a "close" function (which likely all dialogs should have)
 *
 * The `toolbar` slot holds what belongs to the header besides the title (the tabs of a dialog, its search box): it sits under the title in the same
 * bar, so with scroll-aware it is pinned and collapses together with the title.
 */
import ScrollChromeBar from '@/components/common/ScrollChromeBar.vue'

// attributes go on the card title, not on the bar that may wrap it
defineOptions({inheritAttrs: false})

const emit = defineEmits(['close'])

const props = defineProps({
    title: {type: String, default: ''},
    icon: {type: String, default: ''},
    subTitle: {type: String, default: ''},
    hideClose: {type: Boolean, default: false},
    /** pins the header to the top of a scrolling dialog and, on mobile, collapses it to one small button while the content scrolls down */
    scrollAware: {type: Boolean, default: false},
})

const model = defineModel<Boolean>()

</script>

<style scoped>

</style>
