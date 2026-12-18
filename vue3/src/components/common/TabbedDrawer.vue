<template>
    <side-panel v-model="isOpen" v-model:pinned="isPinned" :pinnable="pinnable" :width="width" :use-sheet="useSheet"
                :title="asSheet && tabs.length === 1 ? tabs[0]!.label : ''">
        <template #toolbar v-if="tabs.length > 1">
            <tab-strip v-model="currentTab" density="compact">
                <v-tab v-for="tab in tabs" :key="tab.key" :value="tab.key">
                    <v-icon start size="small">{{ tab.icon }}</v-icon>
                    {{ tab.label }}
                </v-tab>
            </tab-strip>
        </template>

        <v-tabs-window v-model="currentTab">
            <v-tabs-window-item v-for="tab in tabs" :key="tab.key" :value="tab.key">
                <slot :name="tab.key" />
            </v-tabs-window-item>
        </v-tabs-window>

        <template #footer-start v-if="$slots['footer-start']">
            <slot name="footer-start" :active-tab="currentTab" />
        </template>
        <template #footer v-if="$slots.footer">
            <slot name="footer" :active-tab="currentTab" />
        </template>
    </side-panel>
</template>

<script setup lang="ts">
import {computed, ref} from 'vue'
import {useDisplay} from 'vuetify'
import TabStrip from "@/components/common/TabStrip.vue"
import SidePanel from '@/components/common/SidePanel.vue'

const props = withDefaults(defineProps<{
    modelValue: boolean
    activeTab?: string
    pinned?: boolean
    pinnable?: boolean
    tabs: { key: string, label: string, icon: string }[]
    width?: number
    useSheet?: boolean
}>(), {
    activeTab: undefined,
    pinned: false,
    pinnable: true,
    width: 320,
    useSheet: false,
})

const emit = defineEmits<{
    'update:modelValue': [val: boolean]
    'update:activeTab': [val: string]
    'update:pinned': [val: boolean]
}>()

const {mobile: vuetifyMobile} = useDisplay()
const asSheet = computed(() => vuetifyMobile.value || props.useSheet)

const isOpen = computed({
    get: () => props.modelValue,
    set: (val: boolean) => emit('update:modelValue', val),
})

const currentTab = computed({
    get: () => props.activeTab ?? props.tabs[0]?.key ?? '',
    set: (val: string) => emit('update:activeTab', val),
})

const isPinned = computed({
    get: () => props.pinned,
    set: (val: boolean) => emit('update:pinned', val),
})
</script>
