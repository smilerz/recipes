<template>
    <v-form>
        <settings-section-header :title="$t('Meal_Plan')"></settings-section-header>

        <closable-help-alert :text="$t('HouseholdHelp')" :title="$t('Household')"></closable-help-alert>

        <model-select model="MealType" v-model="useUserPreferenceStore().userSettings.defaultMealType"></model-select>

        <settings-save-bar :dirty="useUserPreferenceStore().userSettingsDirty" @save="useUserPreferenceStore().updateUserSettings()"></settings-save-bar>

        <p class="text-title-large mt-2">{{ $t('DeviceSettings') }}</p>
        <v-divider></v-divider>
        <closable-help-alert class="mt-2 mb-2" :title="$t('Help')" :text="$t('DeviceSettingsHelp')"></closable-help-alert>

        <meal-plan-device-settings></meal-plan-device-settings>

    </v-form>
</template>


<script setup lang="ts">
import SettingsSectionHeader from '@/components/settings/SettingsSectionHeader.vue'
import SettingsSaveBar from '@/components/settings/SettingsSaveBar.vue'
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import MealPlanDeviceSettings from "@/components/settings/MealPlanDeviceSettings.vue";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import ClosableHelpAlert from "@/components/display/ClosableHelpAlert.vue";





</script>

<style scoped>

</style>