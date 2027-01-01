<template>
    <page-header :title="book.name" icon="$books"></page-header>
    <v-container v-if="loadError">
        <state-block data-test="book-not-found" :state="loadError">
            <div class="d-flex justify-center ga-2">
                <v-btn v-if="loadError === 'error'" data-test="error-state-retry" color="primary" @click="bookRead.retry()">{{ $t('Retry') }}</v-btn>
                <v-btn :to="{name: 'BooksPage'}" color="primary" variant="tonal">{{ $t('Books') }}</v-btn>
            </div>
        </state-block>
    </v-container>
    <v-container v-else-if="bookRead.state !== 'ready'">
        <state-block state="loading" role="status" :aria-label="$t('Loading')"></state-block>
    </v-container>
    <v-container v-else>
        <request-state :request="entryRead" bar-only></request-state>
        <state-block v-if="entryRead.state === 'loading' && !recipes.length" state="loading" role="status" :aria-label="$t('Loading')"></state-block>

        <v-row>
            <v-col>
                <v-card>
                    <v-card-text v-if="book.shared && book.shared.length > 0">
                        <v-chip-group>
                            <v-label class="me-2">{{ $t('shared_with') }}</v-label>
                            <v-chip v-for="u in book.shared">{{ u.displayName }}</v-chip>
                        </v-chip-group>
                    </v-card-text>
                    <v-card-text class="text-disabled" v-if="book.description" data-test="book-description">
                        {{ book.description }}
                    </v-card-text>
                    <v-expansion-panels v-model="toc">
                        <v-expansion-panel>
                            <v-expansion-panel-title>{{ $t('Table_of_Contents') }}</v-expansion-panel-title>
                            <v-expansion-panel-text>
                                <v-list>
                                    <v-list-item v-for="(entry, i) in recipes" :key="entry.id" @click="page = i; toc = false">
                                        {{ entry.name }}
                                    </v-list-item>
                                </v-list>
                            </v-expansion-panel-text>
                        </v-expansion-panel>
                    </v-expansion-panels>
                </v-card>
            </v-col>
        </v-row>

        <v-row>
            <v-col cols="12">
                <v-window v-model="page">
                    <v-window-item v-for="(entry, i) in recipes" :key="entry.id">
                        <v-row>
                            <v-col cols="12" md="6">
                                <book-entry-card :recipe-overview="recipes[i]"></book-entry-card>
                                <div class="text-center mt-1">
                                    <span class="text-disabled">{{ i + 1 }}</span>
                                </div>
                            </v-col>
                            <v-col cols="6" v-if="mdAndUp && recipes.length > i + 1">
                                <book-entry-card :recipe-overview="recipes[i + 1]"></book-entry-card>
                                <div class="text-center mt-1">
                                    <span class="text-disabled">{{ i + 2 }}</span>
                                </div>
                            </v-col>
                        </v-row>
                    </v-window-item>
                </v-window>
            </v-col>
        </v-row>

        <v-row>
            <v-col class="d-flex justify-center ga-4">
                <v-btn icon="fa-solid fa-chevron-left" variant="tonal" data-testid="book-previous" :aria-label="$t('Previous')" :title="$t('Previous')" :disabled="page <= 0"
                       @click="page = Math.max(0, page - recipesPerPage)"></v-btn>
                <v-btn icon="fa-solid fa-chevron-right" variant="tonal" data-testid="book-next" :aria-label="$t('Next')" :title="$t('Next')" :disabled="page + recipesPerPage >= recipes.length"
                       @click="page = page + recipesPerPage"></v-btn>
            </v-col>
        </v-row>
    </v-container>

    <!-- one "page" is what is shown at once: one recipe on a phone, two on a wide screen -->
    <pagination-bar v-if="!loadError" :page="currentPageNumber" :items-length="totalRecipes" :items-per-page="recipesPerPage"
                    @update:page="value => page = (value - 1) * recipesPerPage"></pagination-bar>
</template>

<script setup lang="ts">
import PaginationBar from '@/components/common/PaginationBar.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import StateBlock from '@/components/common/StateBlock.vue'
import RequestState from '@/components/common/RequestState.vue'


import {computed, onMounted, ref, watch} from "vue";
import {RecipeBook, RecipeOverview} from "@/openapi";
import {api} from "@/api/client";
import {useApiRequest} from "@/composables/useApiRequest";
import {fetchAllPages} from "@/utils/paging_utils";
import {apiErrorInfo} from "@/utils/apiError";
import {useDisplay} from "vuetify";
import BookEntryCard from "@/components/display/BookEntryCard.vue";

const props = defineProps({
    bookId: {type: String, required: true},
})

const {mdAndUp} = useDisplay()

const toc = ref(false)
const page = ref(0)

const manualItems = ref(0)
const filterItems = ref(0)

const recipesPerPage = computed(() => mdAndUp.value ? 2 : 1)
const totalRecipes = computed(() => manualItems.value + filterItems.value)
const currentPageNumber = computed(() => Math.floor(page.value / recipesPerPage.value) + 1)

const book = ref({} as RecipeBook)
const recipes = ref([] as RecipeOverview[])

// bookId is a String route-param prop; apiRecipeBookRetrieve's generated type wants a number but the Raw method just interpolates it
// into the URL path, so passing the string as-is is the existing, tested wire behavior - cast, don't coerce.
const bookRead = useApiRequest(() => api().apiRecipeBookRetrieve({id: props.bookId as unknown as number}), {keep: 'clear'})
const entryRead = useApiRequest(signal => loadRecipes(signal))

/** a book that is not there, or could not be read: the page says it, and stays */
const loadError = computed(() => bookRead.state !== 'error' ? null : apiErrorInfo(bookRead.error).status === 404 ? 'notfound' : 'error')

watch(() => bookRead.data, answer => {
    if (!answer) return
    book.value = answer
    entryRead.run()
})

onMounted(() => {
    bookRead.run()
})

/**
 * the entries of the book and then the recipes matched by its saved filter; each page is shown as soon as it arrives, and what an earlier
 * read that failed had already shown stays until it is read again
 */
async function loadRecipes(signal: AbortSignal) {
    const before = recipes.value
    let read: RecipeOverview[] = []

    function show(more: RecipeOverview[]) {
        const ids = new Set(read.map(rec => rec.id))
        read = read.concat(more.filter(rec => !ids.has(rec.id)))
        const shown = new Set(read.map(rec => rec.id))
        recipes.value = read.concat(before.filter(rec => !shown.has(rec.id)))
    }

    await fetchAllPages(async page => {
        const r = await api().apiRecipeBookEntryList({book: props.bookId as unknown as number, page, pageSize: 50})
        if (signal.aborted) return r
        show(r.results.map(entry => entry.recipeContent))
        manualItems.value = r.count
        return r
    })

    const filter = book.value.filter
    if (filter && !signal.aborted) {
        await fetchAllPages(async page => {
            const r = await api().apiRecipeList({filter: filter.id!, page, pageSize: 50})
            if (signal.aborted) return r
            show(r.results)
            filterItems.value = recipes.value.length - manualItems.value
            return r
        })
    }
    // what is not there any more goes
    recipes.value = read
    filterItems.value = read.length - manualItems.value
    return read
}

</script>

<style scoped></style>
