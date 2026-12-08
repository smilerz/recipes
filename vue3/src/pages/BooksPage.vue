<template>
    <v-container >
        <!-- the head: the title with the create button, and the search, in one bar that follows the scroll -->
        <page-header :title="$t('Books')" icon="$books" :show-back="false">
            <template #actions>
                <v-btn icon color="create" size="small" :aria-label="$t('Create')">
                    <v-icon icon="$create"></v-icon>
                    <model-edit-dialog model="RecipeBook" @create="(arg: RecipeBook) => {books.push(arg)}"></model-edit-dialog>
                </v-btn>
            </template>
            <template #search>
                <v-text-field v-model="query" :label="$t('Search')" clearable hide-details prepend-inner-icon="$search"></v-text-field>
            </template>
        </page-header>
        <v-row>
            <v-col cols="12" md="3" v-for="(b, i) in books">
                <v-card>
                    <crop-image v-if="b.image?.preview" :src="b.image.preview" :crop-data="b.image?.cropData" height="150px" />
                    <v-card-title>
                        <v-icon icon="$books" size="small"></v-icon>
                        {{ b.name }}
                    </v-card-title>
                    <v-card-subtitle>{{ b.createdBy.displayName }}</v-card-subtitle>
                    <v-card-text>
                        {{ b.description }}
                    </v-card-text>
                    <v-card-actions>
                        <v-btn>
                            {{ $t('Edit') }}
                            <model-edit-dialog model="RecipeBook" :item="books[i]"
                                               @delete="(arg: RecipeBook) => { books.splice(books.findIndex((value: RecipeBook) => value.id == arg.id!),1)}"></model-edit-dialog>
                        </v-btn>
                        <v-btn :to="{name: 'BookViewPage', params: {bookId: b.id}}">
                            {{ $t('View') }}
                        </v-btn>
                    </v-card-actions>
                </v-card>
            </v-col>
        </v-row>
    </v-container>
</template>

<script setup lang="ts">
import PageHeader from '@/components/common/PageHeader.vue'


import {onMounted, ref, watch} from "vue";
import {ApiApi, RecipeBook, RecipeBookEntry} from "@/openapi";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import CropImage from "@/components/display/CropImage.vue";
import {useDebouncedSearch} from "@/composables/useDebouncedSearch";

const loading = ref(false)

const viewingBook = ref<null | RecipeBook>(null)
const viewingBookEntries = ref([] as RecipeBookEntry[])

const books = ref([] as RecipeBook[])

const {inputValue: query, debouncedValue: debouncedQuery, signal} = useDebouncedSearch()

onMounted(() => {
    loadBooks()
})

watch(debouncedQuery, () => {
    loadBooks()
})

function loadBooks() {
    const api = new ApiApi()
    loading.value = true
    api.apiRecipeBookList({query: debouncedQuery.value}, {signal: signal.value}).then(r => {
        books.value = r.results
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR)
    }).finally(() => {
        loading.value = false
    })
}

function loadBookEntries(recipeBook : RecipeBook){
    const api = new ApiApi()
    loading.value = true
    api.apiRecipeBookEntryList({})
}

</script>

<style scoped></style>
