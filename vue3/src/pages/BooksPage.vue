<template>
    <!-- the head: the title with the create button, and the search, in one bar that follows the scroll -->
    <page-header :title="$t('Books')" icon="$books">
        <template #actions>
            <v-btn icon color="success" size="small" :aria-label="$t('Create')">
                <v-icon icon="$create"></v-icon>
                <model-edit-dialog model="RecipeBook" @create="addBook"></model-edit-dialog>
            </v-btn>
        </template>
        <template #search>
            <v-text-field v-model="query" :label="$t('Search')" clearable hide-details prepend-inner-icon="$search"></v-text-field>
        </template>
    </page-header>
    <v-container >
        <request-state :request="bookList" :empty="!books.length" empty-icon="$books">
        <v-row>
            <v-col cols="12" md="3" v-for="(b, i) in books" :key="b.id">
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
        </request-state>

    </v-container>

    <!-- outside the page column, like the head, so it spans the screen -->
    <pagination-bar :page="page" :items-length="bookCount" :items-per-page="PAGE_SIZE" @update:page="showPage"></pagination-bar>
</template>

<script setup lang="ts">
import PageHeader from '@/components/common/PageHeader.vue'
import PaginationBar from '@/components/common/PaginationBar.vue'
import RequestState from '@/components/common/RequestState.vue'


import {onMounted, ref, watch} from "vue";
import {RecipeBook} from "@/openapi";
import {api} from "@/api/client";
import {useApiRequest} from "@/composables/useApiRequest";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import CropImage from "@/components/display/CropImage.vue";
import {useDebouncedSearch} from "@/composables/useDebouncedSearch";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";

const userPreferences = useUserPreferenceStore()

/** the server lets only the one who made a book change it; a book shared with the user can be viewed */
function canEdit(book: RecipeBook) {
    const userId = userPreferences.userSettings.user?.id
    return userId === undefined || book.createdBy.id === userId
}

const books = ref([] as RecipeBook[])

function addBook(book: RecipeBook) {
    books.value.push(book)
    bookCount.value++
    // a list that never loaded shows its error over the books: read it, the new one with it
    if (bookList.state === 'error') bookList.retry()
}
const PAGE_SIZE = 50
const page = ref(1)
const bookCount = ref(0)

const {inputValue: query, debouncedValue: debouncedQuery} = useDebouncedSearch()

const bookList = useApiRequest((signal, params: {query: string, page: number}) => api().apiRecipeBookList({...params, pageSize: PAGE_SIZE}, {signal}))
// the cards are edited in place (created, deleted), so they are the page's own copy of the answer
watch(() => bookList.data, answer => {
    if (!answer) return
    books.value = answer.results
    bookCount.value = answer.count
}, {flush: 'sync'})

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
    bookList.run({query: debouncedQuery.value, page: page.value})
}

</script>

<style scoped></style>
