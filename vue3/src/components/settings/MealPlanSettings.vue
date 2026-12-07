<template>
    <v-form>
        <p class="text-title-large">{{ $t('Meal_Plan') }}</p>
        <v-divider class="mb-3"></v-divider>

        <closable-help-alert :text="$t('HouseholdHelp')" :title="$t('Household')"></closable-help-alert>

        <model-select model="MealType" v-model="useUserPreferenceStore().userSettings.defaultMealType"></model-select>

        <v-btn class="mt-3" color="success" @click="useUserPreferenceStore().updateUserSettings()" prepend-icon="$save">{{ $t('Save') }}</v-btn>

        <p class="text-title-large mt-2">{{ $t('DeviceSettings') }}</p>
        <v-divider></v-divider>
        <closable-help-alert class="mt-2 mb-2" :title="$t('Help')" :text="$t('DeviceSettingsHelp')"></closable-help-alert>

        <meal-plan-device-settings></meal-plan-device-settings>

    </v-form>
</template>


<script setup lang="ts">
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import MealPlanDeviceSettings from "@/components/settings/MealPlanDeviceSettings.vue";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import ClosableHelpAlert from "@/components/display/ClosableHelpAlert.vue";





</script>

<style scoped>

</style>