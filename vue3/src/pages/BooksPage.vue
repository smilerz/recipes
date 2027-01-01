<template>
    <!-- the head: the title with the create button, and the search, in one bar that follows the scroll -->
    <page-header :title="$t('Books')" icon="$books">
        <template #actions>
            <v-btn icon color="success" size="small" :aria-label="$t('Create')">
                <v-icon icon="$create"></v-icon>
                <model-edit-dialog model="RecipeBook" @create="(arg: RecipeBook) => {books.push(arg); bookCount++}"></model-edit-dialog>
            </v-btn>
        </template>
        <template #search>
            <v-text-field v-model="query" :label="$t('Search')" clearable hide-details prepend-inner-icon="$search"></v-text-field>
        </template>
    </page-header>
    <v-container >
        <state-block v-if="!loading && !books.length && loadFailed" state="error">
            <v-btn data-test="error-state-retry" color="primary" variant="tonal" @click="loadBooks()">{{ $t('Retry') }}</v-btn>
        </state-block>
        <state-block v-else-if="!loading && !books.length" state="empty" icon="$books" :message="$t('No_Results')"></state-block>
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
                        <v-btn v-if="canEdit(b)">
                            {{ $t('Edit') }}
                            <model-edit-dialog model="RecipeBook" :item="books[i]"
                                               @delete="(arg: RecipeBook) => { books.splice(books.findIndex((value: RecipeBook) => value.id == arg.id!),1); bookCount--}"></model-edit-dialog>
                        </v-btn>
                        <v-btn :to="{name: 'BookViewPage', params: {bookId: b.id}}">
                            {{ $t('View') }}
                        </v-btn>
                    </v-card-actions>
                </v-card>
            </v-col>
        </v-row>

    </v-container>

    <!-- outside the page column, like the head, so it spans the screen -->
    <pagination-bar :page="page" :items-length="bookCount" :items-per-page="PAGE_SIZE" @update:page="showPage"></pagination-bar>
</template>

<script setup lang="ts">
import PageHeader from '@/components/common/PageHeader.vue'
import PaginationBar from '@/components/common/PaginationBar.vue'
import StateBlock from '@/components/common/StateBlock.vue'


import {onMounted, ref, watch} from "vue";
import {ApiApi, RecipeBook} from "@/openapi";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import CropImage from "@/components/display/CropImage.vue";
import {useDebouncedSearch} from "@/composables/useDebouncedSearch";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";

const messages = useMessageStore()

const loading = ref(false)
const loadFailed = ref(false)
const userPreferences = useUserPreferenceStore()

/** the server lets only the one who made a book change it; a book shared with the user can be viewed */
function canEdit(book: RecipeBook) {
    const userId = userPreferences.userSettings.user?.id
    return userId === undefined || book.createdBy.id === userId
}

const books = ref([] as RecipeBook[])
const PAGE_SIZE = 50
const page = ref(1)
const bookCount = ref(0)

const {inputValue: query, debouncedValue: debouncedQuery, signal} = useDebouncedSearch()

onMounted(() => {
    loadBooks()
})

watch(debouncedQuery, () => {
    page.value = 1
    loadBooks()
})

function showPage(next: number) {
    page.value = next
    loadBooks()
    window.scrollTo({top: 0, behavior: 'smooth'})
}

function loadBooks() {
    const api = new ApiApi()
    loading.value = true
    loadFailed.value = false
    const request = signal.value
    api.apiRecipeBookList({query: debouncedQuery.value, page: page.value, pageSize: PAGE_SIZE}, {signal: request}).then(r => {
        books.value = r.results
        bookCount.value = r.count
    }).catch(err => {
        if (err.name === 'AbortError' || err.cause?.name === 'AbortError') return
        loadFailed.value = true
        messages.addError(ErrorMessageType.FETCH_ERROR, err)
    }).finally(() => {
        if (!request.aborted) loading.value = false
    })
}

</script>

<style scoped></style>
