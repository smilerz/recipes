<template>
    <div :aria-busy="props.request.state === 'loading' || (props.request.state === 'idle' && !props.request.cancelled)">
        <state-block v-if="blockState" :state="blockState" :inline="props.inline" :message="blockState === 'empty' ? props.emptyMessage || t('No_Results') : ''"
                     :icon="blockState === 'empty' ? props.emptyIcon : ''" role="status" :aria-label="blockState === 'loading' ? t('Loading') : undefined">
            <template v-if="blockState === 'error'" #default>
                <v-btn color="primary" data-test="error-state-retry" @click="props.request.retry()">{{ t('Retry') }}</v-btn>
            </template>
        </state-block>
        <template v-else>
            <!-- the last answer stays, under a word that it could not be refreshed -->
            <!-- a card, not v-alert: that one is always role="alert", which interrupts -->
            <v-card v-if="props.request.state === 'error'" color="error" variant="tonal" role="status" class="request-state__bar d-flex align-center ga-2 pa-2 mb-2">
                <v-icon icon="fa-solid fa-triangle-exclamation"></v-icon>
                <span class="flex-grow-1">{{ t('err_fetching_resource') }}</span>
                <v-btn variant="text" @click="props.request.retry()">{{ t('Retry') }}</v-btn>
            </v-card>
            <slot></slot>
        </template>
    </div>
</template>

<script setup lang="ts">
/**
 * The body of a screen that shows what a request (useApiRequest) reads: loading until the first answer, empty, the failure with Retry, or the
 * content in the default slot. Content that is already there stays while it is read again, and under a failure.
 */
import {computed, PropType} from 'vue'
import {useI18n} from 'vue-i18n'
import StateBlock from '@/components/common/StateBlock.vue'
import type {ApiRequest} from '@/composables/useApiRequest'
import {apiErrorInfo} from '@/utils/apiError'

const props = defineProps({
    request: {type: Object as PropType<Pick<ApiRequest<any, unknown>, 'data' | 'state' | 'error' | 'retry'> & {cancelled?: boolean}>, required: true},
    /** whether the answer has nothing in it */
    empty: {type: Boolean, default: false},
    emptyMessage: {type: String, default: ''},
    emptyIcon: {type: String, default: ''},
    inline: {type: Boolean, default: false},
    /** only the failure, above content that is always there: a server table stays mounted, as it is what asks for its rows */
    barOnly: {type: Boolean, default: false},
})

const {t} = useI18n()

/** the state to draw in place of the content, or nothing when the content is to be shown */
const blockState = computed(() => {
    if (props.barOnly) return undefined
    const {state, data, error} = props.request
    const nothingToShow = data === undefined || props.empty
    if (state === 'error') {
        if (!nothingToShow) return undefined
        return apiErrorInfo(error).status === 404 ? 'notfound' : 'error'
    }
    // nothing is under way and nothing came: a spinner would turn for good, so offer to ask again
    if (state === 'idle' && props.request.cancelled) return 'error'
    // before the first answer, and while asking again after an empty one, there is no telling that there is nothing
    if (state !== 'ready' && nothingToShow) return 'loading'
    return props.empty ? 'empty' : undefined
})
</script>
