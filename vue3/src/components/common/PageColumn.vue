<template>
    <slot v-if="bare"></slot>
    <!-- the page's own grid: a container, a row and a column, so what is in it lines up with the content of the page at every width -->
    <v-container v-else class="py-0">
        <v-row class="my-0" justify="center">
            <v-col cols="12" v-bind="span" class="py-0">
                <slot></slot>
            </v-col>
        </v-row>
    </v-container>
</template>

<script setup lang="ts">
import {injectPageSpan} from '@/composables/usePageSpan'

/**
 * Where the content of a bar goes (the head of a page, its footer). A bar spans the screen, but its content belongs to the page's column:
 * the same container as the page, and the same columns when the page's content is in some (the span the page provides, see usePageSpan),
 * so Back, the tabs and Save line up with the card under them.
 */
defineProps<{
    /** not in a page (a dialog's footer): the content as it is, with no grid around it */
    bare?: boolean
}>()

const span = injectPageSpan()
</script>
