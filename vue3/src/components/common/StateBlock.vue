<template>
    <div class="state-block text-center" :class="[props.inline ? 'state-block--inline pa-3' : 'pa-8', `state-block--${props.state}`]">
        <v-progress-circular v-if="props.state === 'loading'" indeterminate color="primary" :size="props.inline ? 24 : undefined" :width="props.inline ? 2 : undefined"></v-progress-circular>
        <v-icon v-else-if="picture" :icon="picture" size="48" class="mb-3 text-medium-emphasis"></v-icon>
        <div v-if="text" :class="props.state === 'empty' ? 'text-medium-emphasis' : 'text-title-large'">{{ text }}</div>
        <div v-if="props.hint" class="text-body-medium text-medium-emphasis mt-1">{{ props.hint }}</div>
        <div v-if="$slots.default" class="mt-4"><slot></slot></div>
    </div>
</template>

<script setup lang="ts">
import {computed, PropType} from 'vue'
import {useI18n} from 'vue-i18n'

/**
 * What a screen shows when it has nothing to show: it is loading, it is empty, the fetch failed or what it asked for is not there. The one
 * look and the one wording of the errors; the way out (a button) goes in the default slot. `inline` is the small version, for the body of
 * a list or a dialog.
 */
const props = defineProps({
    state: {type: String as PropType<'loading' | 'empty' | 'error' | 'notfound'>, required: true},
    /** what to say; an error and a not found say it themselves, a loading says nothing */
    message: {type: String, default: ''},
    hint: {type: String, default: ''},
    icon: {type: String, default: ''},
    inline: {type: Boolean, default: false},
})

const {t} = useI18n()

const DEFAULT_ICONS: Record<string, string> = {notfound: 'fa-solid fa-magnifying-glass', error: 'fa-solid fa-triangle-exclamation'}
const picture = computed(() => props.icon || DEFAULT_ICONS[props.state] || '')

const text = computed(() => {
    if (props.message) return props.message
    if (props.state === 'notfound') return t('NotFound')
    if (props.state === 'error') return t('err_fetching_resource')
    return ''
})
</script>
