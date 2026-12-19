<template>
    <v-progress-linear v-if="loading" indeterminate></v-progress-linear>
    <template v-for="section in sections" :key="section.key">
        <div v-if="section.count > 0" :data-test="`affected-${section.key}`">
            <v-list density="compact">
                <v-list-subheader>{{ $t(section.title) }} ({{ section.count }})</v-list-subheader>
                <v-list-item v-for="item in section.items" :key="`${item.model}-${item.id}`" :title="item.name" :subtitle="modelLabel(item.model)"></v-list-item>
            </v-list>
            <pagination-bar v-if="section.count > PAGE_SIZE" :pinned="false" :page="section.page" :items-length="section.count" :items-per-page="PAGE_SIZE"
                            @update:page="load(section, $event)"></pagination-bar>
        </div>
    </template>
</template>

<script setup lang="ts">
/** What deleting one item would touch: what blocks it, what is deleted with it and what loses its reference to it. */
import {onMounted, reactive, ref, PropType} from 'vue'
import {useI18n} from 'vue-i18n'
import PaginationBar from '@/components/common/PaginationBar.vue'
import {EditorSupportedModels, GenericModel, getGenericModelFromString} from '@/types/Models'
import {GenericModelReference} from '@/openapi'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'

const props = defineProps({
    model: {type: String as PropType<EditorSupportedModels>, required: true},
    itemId: {type: Number, required: true},
})

const PAGE_SIZE = 10
const {t, te} = useI18n()
const genericModel = getGenericModelFromString(props.model, t) as GenericModel
const loading = ref(false)

const section = (key: 'protecting' | 'cascading' | 'nulling', title: string) => ({key, title, page: 1, count: 0, items: [] as GenericModelReference[]})
const sections = reactive([section('protecting', 'Blocking'), section('cascading', 'Cascading'), section('nulling', 'Changing')])

const fetchers = {
    protecting: (page: number) => genericModel.getDeleteProtecting({id: props.itemId, page, pageSize: PAGE_SIZE, cache: false}),
    cascading: (page: number) => genericModel.getDeleteCascading({id: props.itemId, page, pageSize: PAGE_SIZE, cache: false}),
    nulling: (page: number) => genericModel.getDeleteNulling({id: props.itemId, page, pageSize: PAGE_SIZE, cache: false}),
}

function load(target: typeof sections[number], page: number) {
    target.page = page
    return fetchers[target.key](page).then(r => {
        target.items = r.results
        target.count = r.count
    }).catch(err => useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err))
}

function modelLabel(model: string): string {
    return te(model) ? t(model) : model.replaceAll('_', ' ')
}

onMounted(() => {
    loading.value = true
    Promise.all(sections.map(s => load(s, 1))).finally(() => loading.value = false)
})
</script>
