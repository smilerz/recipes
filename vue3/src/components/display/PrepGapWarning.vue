<template>
    <!-- the cue that a dish has a sub-recipe nobody planned. A button that says what is missing when it is pressed, since a phone has no hover;
         it sits in rows and cards that open something when tapped, so pressing it must not reach them -->
    <v-btn icon variant="text" size="x-small" density="comfortable" :aria-label="text" @click.stop @keydown.enter.stop>
        <v-icon icon="fa-solid fa-triangle-exclamation" color="warning" size="small"></v-icon>
        <v-menu activator="parent">
            <v-card class="pa-2 text-body-medium" data-test="prep-gap-text">{{ text }}</v-card>
        </v-menu>
    </v-btn>
</template>

<script setup lang="ts">
import {computed, PropType} from "vue";
import {useI18n} from "vue-i18n";

const props = defineProps({
    // the sub-recipes that are not planned, by name
    names: {type: Array as PropType<string[]>, required: true},
})

const {t} = useI18n()

const text = computed(() => t('PrepNotPlanned', {names: props.names.join(', ')}))
</script>
