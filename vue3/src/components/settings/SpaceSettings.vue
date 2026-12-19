<template>
    <v-form>
        <settings-section-header :title="useUserPreferenceStore().activeSpace.name ?? ''"></settings-section-header>

        <space-editor :item-id="useUserPreferenceStore().activeSpace.id!"></space-editor>
    </v-form>
</template>


<script setup lang="ts">
import SettingsSectionHeader from '@/components/settings/SettingsSectionHeader.vue'


import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";
import SpaceLimitsInfo from "@/components/display/SpaceLimitsInfo.vue";
import SpaceEditor from "@/components/model_editors/SpaceEditor.vue";
</script>

<style scoped>

</style>