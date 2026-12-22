<template>
    <dialog-shell ref="shell" v-model="dialog" max-width="400px" :title="$t('Log_Cooking')" :loading="loading">
        <!-- the steps of the number and the stars fire no event the shell can see -->
        <v-number-input v-model="servings" :label="$t('Servings')" :precision="2" @update:model-value="shell?.markEdited()"
                        control-variant="split" :disabled="loading"></v-number-input>
        <v-rating v-model="rating" @update:model-value="shell?.markEdited()" hover clearable density="compact" class="mb-3"
                  :aria-label="$t('Rating')"></v-rating>
        <v-textarea v-model="comment" :label="$t('Comment')" rows="2" auto-grow
                    :disabled="loading"></v-textarea>

        <template #actions>
            <v-btn color="success" prepend-icon="$save" @click="logCooking()" :disabled="loading">
                {{ $t('Save') }}
            </v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">
import {PropType, ref, computed} from "vue";
import {ApiApi, Recipe, RecipeOverview} from "@/openapi";
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";
import DialogShell from '@/components/dialogs/DialogShell.vue'

const props = defineProps({
    recipe: {type: Object as PropType<Recipe | RecipeOverview>, required: true},
    modelValue: {type: Boolean, default: false},
})

const emit = defineEmits(['update:modelValue'])

const dialog = computed({
    get: () => props.modelValue,
    set: (val: boolean) => emit('update:modelValue', val),
})

const servings = ref(props.recipe.servings)
const rating = ref<number>(0)
const comment = ref('')
const loading = ref(false)

const shell = ref<InstanceType<typeof DialogShell> | null>(null)

function logCooking() {
    loading.value = true
    const api = new ApiApi()
    api.apiCookLogCreate({
        cookLog: {
            recipe: props.recipe.id!,
            servings: servings.value,
            ...(rating.value > 0 ? {rating: rating.value} : {}),
            ...(comment.value ? {comment: comment.value} : {}),
        }
    }).then(() => {
        useMessageStore().addPreparedMessage(PreparedMessage.CREATE_SUCCESS)
        dialog.value = false
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    }).finally(() => {
        loading.value = false
    })
}
</script>
