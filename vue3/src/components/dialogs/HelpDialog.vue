<template>
    <dialog-shell v-model="dialog" max-width="1200px" :activator="props.modelValue === undefined ? 'parent' : undefined" icon="fa-solid fa-question" :title="title" flush>
        <template #title>
            <div class="d-flex align-center">
                <v-btn :aria-label="$t('Menu')" :title="$t('Menu')" variant="text" icon="fa-solid fa-bars" @click.stop="drawer = !drawer"></v-btn>
                <span>{{ title }}</span>
            </div>
        </template>

        <help-view v-model="drawer" :default-section="props.defaultSection"></help-view>
    </dialog-shell>
</template>

<script setup lang="ts">
/**
 * The one dialog that shows the help pages. Without a v-model it opens from its parent (the app menu); with one, its owner opens it
 * (the language select, the hierarchy editor), and `defaultSection` and `title` fit it to what the user was doing.
 */
import {computed, ref} from "vue";
import {useDisplay} from "vuetify";
import {useI18n} from "vue-i18n";
import DialogShell from '@/components/dialogs/DialogShell.vue'
import HelpView from "@/components/display/HelpView.vue";

const props = defineProps({
    modelValue: {type: Boolean, default: undefined},
    defaultSection: {type: String, default: undefined},
    title: {type: String, default: ''},
})

const emit = defineEmits(['update:modelValue'])

const {t} = useI18n()
const {mobile} = useDisplay()

const internalDialog = ref(false)
const dialog = computed({
    get: () => props.modelValue !== undefined ? props.modelValue : internalDialog.value,
    set: (val: boolean) => {
        if (props.modelValue !== undefined) emit('update:modelValue', val)
        else internalDialog.value = val
    },
})

const title = computed(() => props.title || t('Help'))

// on a phone the help pages have their own section selector, so the menu starts closed there
const drawer = ref(!mobile.value)
</script>
