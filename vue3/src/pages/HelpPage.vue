<template>

    <v-container height="70vh">
        <page-header :title="$t('Help')" icon="$help" :show-back="false"></page-header>
        <v-row height="70vh" >
            <v-col height="70vh">
                <help-view height="70vh"></help-view>
            </v-col>
        </v-row>

    </v-container>

</template>

<script setup lang="ts">
import PageHeader from '@/components/common/PageHeader.vue'

import HelpView from "@/components/display/HelpView.vue";
</script>

<style scoped>

</style>