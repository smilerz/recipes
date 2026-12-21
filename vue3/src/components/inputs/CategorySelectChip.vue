<template>
    <!-- a menu row (icon, label, caret) where it sits among other rows, a chip everywhere else -->
    <component :is="row ? VListItem : VChip" v-bind="shape">
        {{ $t('Category') }}

        <v-menu activator="parent">
            <v-list density="compact">
                <v-list-item v-for="c in categories" :key="c.id" @click="emit('update', c)">
                    {{ c.name }}
                </v-list-item>
            </v-list>
        </v-menu>
    </component>
</template>

<script setup lang="ts">
import {computed, PropType} from "vue";
import {VChip, VListItem} from "vuetify/components";
import {SupermarketCategory} from "@/openapi";
import {TSupermarketCategory} from "@/types/Models.ts";

const props = defineProps({
    categories: {type: Array as PropType<SupermarketCategory[]>, required: true},
    row: {type: Boolean, default: false},
})

const emit = defineEmits(['update'])

const shape = computed(() => ({
    prependIcon: TSupermarketCategory.icon,
    appendIcon: 'fa-solid fa-caret-down',
    ...(props.row ? {} : {label: true, size: 'small' as const, class: 'ms-1', variant: 'outlined' as const}),
}))
</script>
