<template>
    <dialog-shell v-model="dialog" :dirty="false" width="500" activator="parent" :title="props.title || $t('Scale')">
        <p v-if="props.text">{{ props.text}}</p>
        <scalable-number-input v-model="mutableNumber" @update:model-value="notifyChange"></scalable-number-input>
        <!-- more controls that work on the number, given what it is now and a way to set it -->
        <slot name="extra" :value="mutableNumber" :set="setNumber"></slot>

        <template #actions-start v-if="$slots['actions-start']">
            <!-- extra buttons on the left, e.g. Reset -->
            <slot name="actions-start" :value="mutableNumber" :set="setNumber"></slot>
        </template>

        <template #actions>
            <!-- a cleared field holds no number to save -->
            <v-btn color="success" prepend-icon="$save" :disabled="!Number.isFinite(mutableNumber)" @click="emit('confirm', mutableNumber); dialog=false">{{ $t('Save') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import {defineComponent, onMounted, ref, watch} from 'vue'
import DialogShell from '@/components/dialogs/DialogShell.vue'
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