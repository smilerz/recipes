<template>
    <v-tabs v-model="tab" :disabled="props.loading" :grow="props.grow" show-arrows class="tab-strip">
        <slot></slot>
    </v-tabs>
</template>

<script setup lang="ts">
/**
 * The tab strip of the app, of an editor, a page, a drawer or a dialog: the tabs share the width (unless told otherwise), none can be picked
 * while it loads, and where the strip is wider than the screen the side with more tabs fades out the way every sideways row does. The tabs
 * (v-tab) are its content; show-arrows only makes the slide group say which side has more (its arrow buttons are hidden, and the side fades); the window under it stays with the page. What else is given to it (density, a class) goes on the strip.
 */
const props = defineProps({
    loading: {type: Boolean, default: false},
    grow: {type: Boolean, default: true},
})

const tab = defineModel<string>()
</script>

<style scoped>
/* the clipped side fades out: the mask only hides, it paints no colour, so it follows any theme. The fades are shared (Tandoor.vue) */
.tab-strip :deep(.v-slide-group__prev),
.tab-strip :deep(.v-slide-group__next) {
    display: none;
}

.tab-strip:has(.v-slide-group__next:not(.v-slide-group__next--disabled)) :deep(.v-slide-group__container) {
    mask-image: var(--side-fade-right);
}

.tab-strip:has(.v-slide-group__prev:not(.v-slide-group__prev--disabled)) :deep(.v-slide-group__container) {
    mask-image: var(--side-fade-left);
}

.tab-strip:has(.v-slide-group__next:not(.v-slide-group__next--disabled)):has(.v-slide-group__prev:not(.v-slide-group__prev--disabled)) :deep(.v-slide-group__container) {
    mask-image: var(--side-fade-both);
}
</style>
