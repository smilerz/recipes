<template>
    <div class="d-flex align-center ga-2" :style="{minWidth: 0, maxWidth: mobile ? undefined : '560px'}">
        <!-- the two pickers share the line (Location gets the larger share: its name is the longer one): a narrow bar on desktop, the full width on a phone -->
        <model-select
            model="Food"
            :model-value="foodId"
            @update:model-value="emit('update:foodId', $event ?? null)"
            :object="false"
            density="compact"
            mode="single"
            :can-clear="true"
            :search-on-load="true"
            hide-details
            style="min-width: 0; flex: 2 1 0"
        />
        <model-select
            model="InventoryLocation"
            v-model="inventoryLocation"
            density="compact"
            hide-details
            style="min-width: 0; flex: 3 1 0"
        />
    </div>
</template>

<script setup lang="ts">

import {useDisplay} from "vuetify";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import type {InventoryLocation} from "@/openapi";

defineProps<{
    /** the Food filter's food (id), if one is chosen */
    foodId: number | null
}>()

const inventoryLocation = defineModel<InventoryLocation | undefined>('inventoryLocation')

const emit = defineEmits<{
    'update:foodId': [id: number | null]
}>()

const {mobile} = useDisplay()

</script>
