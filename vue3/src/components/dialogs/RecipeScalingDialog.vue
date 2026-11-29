<template>
    <v-dialog width="500" activator="parent" v-model="dialog">

        <v-card>
            <v-closable-card-title :title="title" v-model="dialog"></v-closable-card-title>

            <v-card-text>
                <p v-if="props.text">{{ props.text }}</p>
                <scalable-number-input v-model="mutableNumber" @update:model-value="notifyChange"></scalable-number-input>

                <template v-if="props.recipe.diameter">
                    <v-number-input class="mt-4" :label="$t('Diameter')" v-model="diameter" @update:modelValue="changeDiameter">
                        <template #append-inner>
                            <span class="pa-2">{{ props.recipe?.diameterText }}</span>
                        </template>
                    </v-number-input>
                </template>

            </v-card-text>
            <v-card-actions>
                <v-btn color="warning" prepend-icon="$reset" @click="mutableNumber=props.recipe?.servings ?? 1; diameter = props.recipe?.diameter ?? 0; notifyChange()">{{ $t('Reset') }}</v-btn>
                <v-btn color="save" prepend-icon="$save" @click="emit('confirm', mutableNumber); dialog=false">{{ $t('Save') }}</v-btn>
            </v-card-actions>
        </v-card>

    </v-dialog>
</template>

<script setup lang="ts">

import {defineComponent, onMounted, PropType, ref, watch} from 'vue'
import VClosableCardTitle from "@/components/dialogs/VClosableCardTitle.vue";
import {Recipe} from "@/openapi";
import ScalableNumberInput from "@/components/inputs/ScalableNumberInput.vue";

const emit = defineEmits({
    change(payload: number) {
        return payload
    },
    confirm(payload: number) {
        return payload
    }
})

const props = defineProps({
    recipe: {type: {} as PropType<Recipe>, required: true},
    number: {type: Number, default: 0},
    title: {type: String, default: 'Number'},
    text: {type: String, default: ''},
})

const dialog = ref(false)
const mutableNumber = ref(0)
const diameter = ref(props.recipe?.diameter ?? 0)

watch(() => props.number, (newVal) => {
    mutableNumber.value = newVal
})

onMounted(() => {
    mutableNumber.value = props.number
})

/** tell the parent the number as it is now */
function notifyChange() {
    emit('change', mutableNumber.value)
}

/**
 * adjust the servings value according to the diameter difference
 * @param value
 */
function changeDiameter(value: number) {
    if (props.recipe && props.recipe.diameter && props.recipe.diameter > 0) {
        mutableNumber.value = (props.recipe.servings ? props.recipe.servings : 1) * Math.round(Math.pow(value / props.recipe?.diameter!, 2) * 100) / 100
        notifyChange()
    }
}

</script>


<style scoped>

</style>