<template>
    <!-- help on request: a button, and a short note only once it is pressed (not the dismissable-forever alert, which could never be asked for again) -->
    <div class="prep-help">
        <v-btn icon="$help" size="x-small" variant="text" :aria-label="$t('Help')" :title="$t('Help')" :aria-expanded="String(open)" data-test="prep-help" @click="open = !open"></v-btn>
        <v-alert v-if="open" density="compact" closable class="prep-help-text mt-1" data-test="prep-help-text" @click:close="open = false">
            <!-- the head is the "i" alone, like the app's other help alerts -->
            <div class="mb-1"><v-icon icon="$help" size="small"></v-icon></div>
            {{ $t('PrepHelp') }}
        </v-alert>
    </div>
</template>

<script setup lang="ts">
import {ref} from "vue";

const open = ref(false)
</script>

<style scoped>
/* the button sits on the parent's row and the note takes a line of its own below it, so the parent must be a wrapping flex row */
.prep-help {
    display: contents;
}
.prep-help-text {
    flex: 0 0 100%;
}
</style>
