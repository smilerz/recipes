<template>
    <!-- the cue that a dish needs attention: a sub-recipe nobody planned, or food it is missing. A button that says what when it is pressed, since a phone has no hover;
         it sits in rows and cards that open something when tapped, so pressing it must not reach them -->
    <v-btn icon variant="text" size="x-small" density="comfortable" :aria-label="lines.join('. ')" @click.stop @keydown.enter.stop>
        <v-icon icon="fa-solid fa-triangle-exclamation" color="warning" size="small"></v-icon>
        <v-menu activator="parent">
            <v-card class="pa-2 text-body-medium" data-test="prep-gap-text">
                <div v-for="line in lines" :key="line" data-test="prep-gap-line">{{ line }}</div>
            </v-card>
        </v-menu>
    </v-btn>
</template>

<script setup lang="ts">
import {computed, PropType} from "vue";
import {useI18n} from "vue-i18n";

const props = defineProps({
    // the sub-recipes that are not planned, by name
    names: {type: Array as PropType<string[]>, default: () => []},
    // the foods the dish is missing, by name
    missing: {type: Array as PropType<string[]>, default: () => []},
})

const {t} = useI18n()

const lines = computed(() => [
    ...(props.names.length ? [t('PrepNotPlanned', {names: props.names.join(', ')})] : []),
    ...(props.missing.length ? [t('MissingFoods', {names: props.missing.join(', ')})] : []),
])
</script>
