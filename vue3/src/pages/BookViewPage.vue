<template>
    <page-header :title="book.name" icon="$books"></page-header>
    <v-container v-if="loadError">
        <state-block data-test="book-not-found" :state="loadError">
            <v-btn :to="{name: 'BooksPage'}" color="primary" variant="tonal">{{ $t('Books') }}</v-btn>
        </state-block>
    </v-container>
    <v-container v-else>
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


import {computed, onMounted, ref} from "vue";
import {ApiApi, RecipeBook, RecipeOverview} from "@/openapi";
import {fetchAllPages} from "@/utils/paging_utils";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import {useDisplay} from "vuetify";
import BookEntryCard from "@/components/display/BookEntryCard.vue";

const props = defineProps({
    bookId: {type: String, required: true},
})

const {mdAndUp} = useDisplay()

const loadError = ref<null | 'notfound' | 'error'>(null)
const toc = ref(false)
const page = ref(0)

const manualItems = ref(0)
const filterItems = ref(0)

const recipesPerPage = computed(() => mdAndUp.value ? 2 : 1)
const totalRecipes = computed(() => manualItems.value + filterItems.value)
const currentPageNumber = computed(() => Math.floor(page.value / recipesPerPage.value) + 1)

const book = ref({} as RecipeBook)
const recipes = ref([] as RecipeOverview[])

onMounted(() => {
    loadBook()
})

/**
 * load the given book and then its recipes
 */
function loadBook() {
    const api = new ApiApi()
    loadError.value = null

    // bookId is a String route-param prop; apiRecipeBookRetrieve's generated type wants a
    // number but the Raw method just interpolates it into the URL path, so passing the string
    // as-is is the existing, tested wire behavior - cast, don't coerce.
    api.apiRecipeBookRetrieve({id: props.bookId as unknown as number}).then(r => {
        book.value = r

        loadRecipes().catch(err => {
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        })
    }).catch(err => {
        if (err?.response?.status == 404) {
            // no toast: the page says it, and stays
            loadError.value = 'notfound'
        } else {
            loadError.value = 'error'
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        }
    })
}

/**
 * the entries of the book and then the recipes matched by its saved filter; each page is shown as soon as it arrives
 */
async function loadRecipes() {
    const api = new ApiApi()

    await fetchAllPages(async page => {
        const r = await api.apiRecipeBookEntryList({book: props.bookId as unknown as number, page, pageSize: 50})
        recipes.value.push(...r.results.map(entry => entry.recipeContent))
        manualItems.value = r.count
        return r
    })

    const filter = book.value.filter
    if (!filter) return
    await fetchAllPages(async page => {
        const r = await api.apiRecipeList({filter: filter.id!, page, pageSize: 50})
        const existingIds = new Set(recipes.value.map(rec => rec.id))
        recipes.value = recipes.value.concat(r.results.filter(rec => !existingIds.has(rec.id)))
        filterItems.value = recipes.value.length - manualItems.value
        return r
    })
}

</script>

<style scoped></style>
