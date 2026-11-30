<template>
    <v-dialog width="500" activator="parent" v-model="dialog">

            <v-card>
                <v-closable-card-title :title="title" v-model="dialog"></v-closable-card-title>

                <v-card-text>
                    <p v-if="props.text">{{ props.text}}</p>
                    <scalable-number-input v-model="mutableNumber" @update:model-value="notifyChange"></scalable-number-input>

                </v-card-text>
                <v-card-actions>
                    <v-btn @click=" dialog=false">{{ $t('Close') }}</v-btn>
                    <v-btn color="save" prepend-icon="$save" @click="emit('confirm', mutableNumber); dialog=false">{{ $t('Save') }}</v-btn>
                </v-card-actions>
            </v-card>

    </v-dialog>
</template>

<script setup lang="ts">

import {defineComponent, onMounted, ref, watch} from 'vue'
import VClosableCardTitle from "@/components/dialogs/VClosableCardTitle.vue";
import ScalableNumberInput from "@/components/inputs/ScalableNumberInput.vue";

// a validator says whether the arguments are valid: any number is, zero included (returning the payload would call 0 invalid)
const emit = defineEmits({
    change(payload: number) {
        return Number.isFinite(payload)
    },
    confirm(payload: number) {
        return Number.isFinite(payload)
    }
})

const props = defineProps({
    number: {type: Number, default: 0},
    title: {type: String, default: 'Number'},
    text: {type: String, default: ''},
})

const dialog = ref(false)
const mutableNumber = ref(0)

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
</script>


<style scoped>

</style>