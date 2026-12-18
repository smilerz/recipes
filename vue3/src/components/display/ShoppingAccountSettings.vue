<template>
    <v-list density="compact" data-test="shopping-account-settings">
        <v-list-item>
            <v-number-input
                data-test="setting-auto-sync"
                :label="$t('shopping_auto_sync')"
                :hint="$t('shopping_auto_sync_desc')"
                control-variant="split"
                v-model="settings.shoppingAutoSync"
                :step="minSyncInterval"
                :min="settings.shoppingAutoSync == 0 ? 0 : minSyncInterval"
            >
                <template #append>
                    <v-btn :title="$t('Disable')" @click="settings.shoppingAutoSync = 0">{{ $t('Disable') }}</v-btn>
                </template>
            </v-number-input>
        </v-list-item>
        <v-list-item>
            <v-number-input data-test="setting-default-delay" :label="$t('default_delay')" :hint="$t('default_delay_desc')" control-variant="split"
                            v-model="settings.defaultDelay" :min="1"></v-number-input>
        </v-list-item>
        <v-list-item>
            <v-number-input data-test="setting-recent-days" :label="$t('shopping_recent_days')" :hint="$t('shopping_recent_days_desc')" control-variant="split"
                            v-model="settings.shoppingRecentDays" :min="0"></v-number-input>
        </v-list-item>
        <v-list-item>
            <v-checkbox data-test="setting-left-handed" :label="$t('left_handed')" :hint="$t('left_handed_help')" v-model="settings.leftHanded"></v-checkbox>
        </v-list-item>
    </v-list>
</template>

<script setup lang="ts">
/**
 * The settings of the account that belong to the shopping list, changed here where the list is. They are saved when the person stops changing
 * them (they are the account's, not this device's), and are also in the settings pages.
 */
import {computed, watch} from 'vue'
import {useDebounceFn} from '@vueuse/core'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

const store = useUserPreferenceStore()
const settings = computed(() => store.userSettings)
const minSyncInterval = computed(() => Number(store.serverSettings.shoppingMinAutosyncInterval))

const save = useDebounceFn(() => store.updateUserSettings(true), 800)

// by value: a save replaces the settings with the server's answer, which is not a change to save again
watch(() => JSON.stringify([settings.value.shoppingAutoSync, settings.value.defaultDelay, settings.value.shoppingRecentDays, settings.value.leftHanded]), save)
</script>
