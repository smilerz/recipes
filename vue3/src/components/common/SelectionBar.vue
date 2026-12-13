<template>
    <!-- it lies on the page head's band: no card of its own -->
    <v-card flat>
        <v-card-text class="d-flex align-center pt-2 pb-2" :class="mobile ? 'px-1' : undefined">
            <v-btn
                icon
                variant="text"
                size="small"
                :aria-label="$t('Close')"
                @click="emit('close')"
            >
                <v-icon icon="$close"></v-icon>
            </v-btn>

            <v-btn variant="text" class="text-none" :size="mobile ? 'small' : 'default'" append-icon="fa-solid fa-caret-down">
                <span aria-live="polite">{{ $t('Select') }} ({{ selectedCount }})</span>
                <v-menu activator="parent" close-on-content-click>
                    <v-list density="compact">
                        <v-list-item @click="emit('select-all')">
                            {{ props.matching === undefined ? $t('SelectAll') : $t('Select_Page') }}
                        </v-list-item>
                        <v-list-item v-if="props.matching" @click="emit('select-all-matching')">
                            {{ $t('SelectAll') }} ({{ props.matching }})
                        </v-list-item>
                        <v-list-item @click="emit('select-none')">
                            {{ $t('None') }}
                        </v-list-item>
                    </v-list>
                </v-menu>
            </v-btn>

            <v-spacer />

            <template v-if="!mobile">
                <v-btn
                    v-for="a in props.actions"
                    :key="a.key"
                    variant="text"
                    class="text-none"
                    :class="a.danger ? 'text-error' : undefined"
                    :prepend-icon="a.icon"
                    :disabled="a.disabled"
                    :data-test="a.dataTest ?? `batch-${a.key}`"
                    @click="a.run()"
                >{{ $t(a.labelKey) }}</v-btn>
                <slot name="actions" />
            </template>
            <template v-else>
                <v-btn variant="text" class="text-none" size="small" append-icon="fa-solid fa-caret-down">
                    {{ $t('Actions') }}
                    <v-menu activator="parent" close-on-content-click>
                        <v-list density="compact">
                            <v-list-item
                                v-for="a in props.actions"
                                :key="a.key"
                                :prepend-icon="a.icon"
                                :title="$t(a.labelKey)"
                                :class="a.danger ? 'text-error' : undefined"
                                :disabled="a.disabled"
                                :data-test="a.dataTest ?? `batch-${a.key}`"
                                @click="a.run()"
                            ></v-list-item>
                            <slot name="actions-menu" />
                        </v-list>
                    </v-menu>
                </v-btn>
            </template>
        </v-card-text>
    </v-card>
</template>

<script setup lang="ts">
import {useDisplay} from 'vuetify'

const {mobile} = useDisplay()

/**
 * What can be done to the selection. A host gives the list once and the bar draws it as buttons on a desktop and as menu items on a phone;
 * what does not fit a list (a chip with its own menu) goes in the `actions` / `actions-menu` slots, drawn after the list.
 */
export interface SelectionAction {
    key: string
    labelKey: string
    icon: string
    run: () => void
    danger?: boolean
    disabled?: boolean
    /** defaults to `batch-<key>` */
    dataTest?: string
}

const props = defineProps<{
    selectedCount: number
    actions?: SelectionAction[]
    /** a paged list: how many items match, on all its pages */
    matching?: number
}>()

const emit = defineEmits<{
    close: []
    'select-all': []
    'select-all-matching': []
    'select-none': []
}>()
</script>
