<template>
    <v-btn class="chrome-bar__compact" :class="[`chrome-bar__compact--${props.edge}`, {'scroll-peek--shown': props.shown}]" :icon="props.icon" width="56" height="32" rounded="pill" elevation="3"
           :aria-label="props.label || $t('More')" :title="props.label || $t('More')" :tabindex="props.shown ? 0 : -1"></v-btn>
</template>

<script setup lang="ts">
/** The small light button that floats over content: by default the one left where a bar has stepped aside, to bring it back. Its host
 * places it and says when it shows. */
const props = defineProps({
    edge: {type: String as () => 'top' | 'bottom', required: true},
    shown: {type: Boolean, default: false},
    icon: {type: String, default: '$more'},
    /** what it opens, when that is not the bar */
    label: {type: String, default: ''},
})
</script>

<style scoped>
.chrome-bar__compact {
    position: absolute;
    opacity: 0;
    transform: scale(0.7);
    pointer-events: none;
    visibility: hidden;
    /* light, so it stays out of the way of the content it floats over */
    color: rgba(var(--v-theme-on-surface), var(--v-disabled-opacity));
    background: rgba(var(--v-theme-surface), 0.3);
    transition: opacity 0.2s ease, transform 0.2s ease, visibility 0s 0.2s;
}

.chrome-bar__compact--top {
    top: 6px;
    right: 6px;
}

.chrome-bar__compact--bottom {
    bottom: 6px;
    left: 6px;
}

.chrome-bar__compact.scroll-peek--shown {
    opacity: 1;
    transform: none;
    pointer-events: auto;
    visibility: visible;
    transition: opacity 0.2s ease, transform 0.2s ease, visibility 0s;
}

/* the hit area reaches past the 56x32 button: 8px above and below, 4px to each side, a 64x48 touch target */
.chrome-bar__compact::after {
    content: '';
    position: absolute;
    inset: -8px -4px;
}

@media (prefers-reduced-motion: reduce) {
    .chrome-bar__compact {
        transition: none;
    }
}
</style>
