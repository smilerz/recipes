<template>
    <v-col cols="12" md="6" lg="4">
        <v-card :prepend-icon="genericModel.model.icon" :title="$t(genericModel.model.localizationKey)" :subtitle="$t(genericModel.model.localizationKeyDescription)"
                :to="disabled ? undefined : {name: 'ModelListPage', params: {model: genericModel.model.name}}"
                :disabled="disabled"
                append-icon="fa-solid fa-arrow-right">
        </v-card>
    </v-col>
</template>

<script setup lang="ts">

import {EditorSupportedModels, getGenericModelFromStringOrDefault} from "@/types/Models.ts";
import {computed, PropType} from "vue";
import {useI18n} from "vue-i18n";

const {t} = useI18n()

const props = defineProps({
    model: {
        type: String as PropType<EditorSupportedModels>,
        default: 'food'
    },
    disabled: {
        type: Boolean,
        default: false
    },
})

const genericModel = computed(() => getGenericModelFromStringOrDefault(props.model, t))

</script>


<style scoped>

</style>