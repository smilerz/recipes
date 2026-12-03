<template>
    <v-dialog width="500" activator="parent" v-model="dialog">

            <v-card>
                <v-closable-card-title :title="props.title || $t('Scale')" v-model="dialog"></v-closable-card-title>

                <v-card-text>
                    <p v-if="props.text">{{ props.text}}</p>
                    <scalable-number-input v-model="mutableNumber" @update:model-value="notifyChange"></scalable-number-input>
                    <!-- more controls that work on the number, given what it is now and a way to set it -->
                    <slot name="extra" :value="mutableNumber" :set="setNumber"></slot>

                </v-card-text>
                <v-card-actions>
                    <!-- extra buttons on the left, e.g. Reset -->
                    <slot name="actions-start" :value="mutableNumber" :set="setNumber"></slot>
                    <v-spacer></v-spacer>
                    <!-- nothing is applied until Save, so leaving is Cancel -->
                    <v-btn variant="text" @click="dialog = false">{{ $t('Cancel') }}</v-btn>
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
    },
    open() {
        return true
    }
})

const props = defineProps({
    number: {type: Number, default: 0},
    title: {type: String, default: ''},
    text: {type: String, default: ''},
})

const dialog = ref(false)
const mutableNumber = ref(0)

watch(() => props.number, (newVal) => {
    mutableNumber.value = newVal
})

// every opening starts from the number as it is now: what was changed and then cancelled must not come back
watch(dialog, (isOpen) => {
    if (isOpen) {
        mutableNumber.value = props.number
        emit('open')
    }
})

onMounted(() => {
    mutableNumber.value = props.number
})

/** tell the parent the number as it is now */
function notifyChange() {
    emit('change', mutableNumber.value)
}

/** set the number from outside the field (a slot's control), and tell the parent */
function setNumber(value: number) {
    mutableNumber.value = value
    notifyChange()
}
</script>


<style scoped>

</style>