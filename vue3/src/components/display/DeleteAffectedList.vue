<template>
    <v-progress-linear v-if="loading" indeterminate></v-progress-linear>
    <template v-for="section in sections" :key="section.key">
        <!-- a list that could not be read says so under its own title: nothing blocking is not the same as not knowing -->
        <div v-if="section.read.state === 'error'">
            <div v-if="!section.read.data?.count" class="text-body-medium px-4">{{ $t(section.title) }}</div>
            <request-state :request="section.read" :empty="!section.read.data?.count" inline></request-state>
        </div>
        <div v-if="(section.read.data?.count ?? 0) > 0" :data-test="`affected-${section.key}`">
            <v-list density="compact">
                <v-list-subheader>{{ $t(section.title) }} ({{ section.read.data!.count }})</v-list-subheader>
                <v-list-item v-for="item in section.read.data!.results" :key="`${item.model}-${item.id}`" :title="item.name" :subtitle="modelLabel(item.model)"></v-list-item>
            </v-list>
            <pagination-bar v-if="section.read.data!.count > PAGE_SIZE" :pinned="false" :page="section.page" :items-length="section.read.data!.count" :items-per-page="PAGE_SIZE"
                            @update:page="load(section, $event)"></pagination-bar>
        </div>
    </template>
</template>

<script setup lang="ts">
/** What deleting one item would touch: what blocks it, what is deleted with it and what loses its reference to it. */
import {computed, onMounted, reactive, watch, PropType} from 'vue'
import {useI18n} from 'vue-i18n'
import PaginationBar from '@/components/common/PaginationBar.vue'
import RequestState from '@/components/common/RequestState.vue'
import {useApiRequest} from '@/composables/useApiRequest'
import {EditorSupportedModels, GenericModel, getGenericModelFromString} from '@/types/Models'

const props = defineProps({
    model: {type: String as PropType<EditorSupportedModels>, required: true},
    itemId: {type: Number, required: true},
})

const PAGE_SIZE = 10
const {t, te} = useI18n()
const genericModel = computed(() => getGenericModelFromString(props.model, t) as GenericModel)

const fetchers = {
    protecting: (page: number) => genericModel.value.getDeleteProtecting({id: props.itemId, page, pageSize: PAGE_SIZE, cache: false}),
    cascading: (page: number) => genericModel.value.getDeleteCascading({id: props.itemId, page, pageSize: PAGE_SIZE, cache: false}),
    nulling: (page: number) => genericModel.value.getDeleteNulling({id: props.itemId, page, pageSize: PAGE_SIZE, cache: false}),
}

const section = (key: keyof typeof fetchers, title: string) => ({
    key, title, page: 1,
    read: useApiRequest((_signal, page: number) => fetchers[key](page)),
})
const sections = reactive([section('protecting', 'Blocking'), section('cascading', 'Cascading'), section('nulling', 'Changing')])

const loading = computed(() => sections.some(s => s.read.state === 'loading'))

function load(target: typeof sections[number], page: number) {
    target.page = page
    return target.read.run(page)
}

function modelLabel(model: string): string {
    return te(model) ? t(model) : model.replaceAll('_', ' ')
}

onMounted(() => sections.forEach(s => load(s, 1)))

watch(() => [props.model, props.itemId], () => sections.forEach(s => {
    // what the item before would touch says nothing about this one
    s.read.data = undefined
    load(s, 1)
}))
</script>
