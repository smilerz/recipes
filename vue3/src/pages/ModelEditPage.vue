<template>
    <v-container>
        <page-header>
            <template #actions>
            <v-btn variant="flat" @click="router.push({name : 'RecipeViewPage', params: {id: props.id}})" prepend-icon="fa-solid fa-eye"
                   v-if="props.id && model.toLowerCase() == 'recipe'">{{ $t('View') }}
            </v-btn>
            </template>
        </page-header>
        <v-row density="compact">
            <v-col>
                <component :is="editorComponent" :item-id="id" @delete="objectDeleted" @create="(obj: any) => objectCreated(obj)"></component>
            </v-col>
        </v-row>

    </v-container>
</template>

<script setup lang="ts">
import PageHeader from '@/components/common/PageHeader.vue'

import {useRouter} from "vue-router";
import {EditorSupportedModels, getGenericModelFromStringOrDefault} from "@/types/Models";
import {PropType, shallowRef, watch} from "vue";
import {useI18n} from "vue-i18n";

const {t} = useI18n()
const router = useRouter()

const props = defineProps({
    model: {type: String as PropType<EditorSupportedModels>, required: true},
    id: {type: String, required: false, default: undefined},
})

const editorComponent = shallowRef(getGenericModelFromStringOrDefault(props.model, t).model.editorComponent)

//TODO quick hack for some edge cases, move to proper reinitialization of all model editors should this case occur (currently only recipe editor create new via navigation btn)
watch(() => props.id, (newValue, oldValue) => {
    if (newValue != oldValue) {
        location.reload()
    }
})

/**
 * after creation open object with correct URL in edit mode
 * @param obj obj that was created
 */
function objectCreated(obj: any) {
    if (obj.id) {
        router.push({name: 'ModelEditPage', params: {model: props.model, id: obj.id}})
    }
}

/**
 * determines where to redirect user after object deletion based on selected model
 */
function objectDeleted() {
    if (props.model.toLowerCase() == 'recipe') {
        router.push({name: 'StartPage'})
    } else {
        router.go(-1)
    }
}

</script>

<style scoped>

</style>