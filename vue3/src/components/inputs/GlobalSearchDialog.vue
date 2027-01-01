<template>
    <slot name="activator" >
        <v-btn :aria-label="$t('Search')" :title="$t('Search')" @click="dialog = true" variant="plain" icon="fa-solid fa-search" class="mr-1 fa-fw d-print-none" v-if="mobile"></v-btn>
        <v-btn @click="dialog = true" variant="plain" class="d-print-none"  v-else>
            <v-icon icon="fa-solid fa-search" class="mr-1 fa-fw"></v-icon>
            <span class="d-none d-sm-block">{{ $t('Search') }}</span>
            <v-chip size="x-small" variant="tonal" class="d-none d-md-flex ml-1" label>{{ $t('Ctrl+K') }}</v-chip>
        </v-btn>
    </slot>

    <dialog-shell v-model="dialog" dismiss="close"
                  location-strategy="connected"
                  :max-width="(mobile) ? '100vw': '800px'"
                  :fullscreen="mobile"
                  :title="$t('Search')"
    >
        <!-- the search box belongs to the header: it stays where it is while the results scroll -->
        <template #toolbar>
            <div class="px-4 pb-2 pt-0 pt-md-2">
                <v-text-field
                    id="id_global_search_input"
                    v-model="searchQuery"
                    autocomplete="off"
                    clearable
                    :placeholder="$t('Search')"
                    prepend-inner-icon="fas fa-search"
                    variant="solo"
                    :loading="flatListLoading || asyncLoading"
                ></v-text-field>
            </div>
        </template>

        <v-card :variant="cardVariant(index)" v-for="(item, index) in searchResults" hover class="mt-1" @click="selectedResult = index" :key="index">
            <v-card-title @click="goToSelectedRecipe(index)">
                <v-avatar v-if="item.image" :image="item.image"></v-avatar>
                <v-avatar v-else-if="item.recipeId !== undefined" color="tandoor">{{ item.name.charAt(0) }}</v-avatar>
                <v-icon :icon="item.icon" v-if="item.icon"></v-icon>
                {{ item.name }}
            </v-card-title>
        </v-card>
        <v-divider class="d-none d-sm-block mt-2"></v-divider>
        <!-- keybind info shown on screens at least sm -->
        <div class="d-none d-sm-block pt-2">
            <v-chip size="x-small" class="mr-1" label><i class="fas fa-arrow-up"></i></v-chip>
            <v-chip size="x-small" class="mr-1" label><i class="fas fa-arrow-down"></i></v-chip>
            <small class="mr-2">{{ $t('to_navigate') }}</small>
            <v-chip size="x-small" class="mr-1" label><i class="fas fa-level-down-alt fa-rotate-90"></i></v-chip>
            <small class="mr-2">{{ $t('to_select') }}</small>
            <v-chip size="x-small" class="mr-1" label> esc</v-chip>
            <small>{{ $t('to_close') }}</small>

        </div>

        <template #actions>
        <v-btn @click="dialog=false"  :to="{name: 'SearchPage'}" variant="tonal" prepend-icon="$search">{{ $t('Advanced') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import {computed, onMounted, onUnmounted, ref, watch} from 'vue'
import {SearchResult} from "@/types/SearchTypes";
import {Recipe, RecipeFlat, RecipeOverview} from "@/openapi";
import {api} from "@/api/client";
import {apiErrorInfo} from "@/utils/apiError";
import {useRouter} from "vue-router";
import {useDisplay} from "vuetify";
import DialogShell from "@/components/dialogs/DialogShell.vue";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import {useI18n} from "vue-i18n";
import {useDebouncedSearch} from "@/composables/useDebouncedSearch";

const router = useRouter()
const {mobile} = useDisplay()
const {t} = useI18n()

const dialog = ref(false)
const recipes = ref([] as Recipe[])
const flatRecipes = ref([] as RecipeFlat[])
const {inputValue: searchQuery, debouncedValue: debouncedSearchQuery, signal, reset: resetSearch} = useDebouncedSearch()
const selectedResult = ref(0)
const asyncSearchResults = ref([] as RecipeOverview[])
// the text the server's results answer: those of another text are not listed
const asyncSearchText = ref('')

const flatListLoading = ref(false)
const asyncLoading = ref(false)

/**
 * build array of search results
 * uses custom type to be able to incorporate recent items, plans, books, ... at a later stage
 */
const searchResults = computed(() => {
    let searchResults = [] as Array<SearchResult>

    if (searchQuery.value != '' && searchQuery.value != null) {
        flatRecipes.value.filter(fr => fr.name.toLowerCase().includes(searchQuery.value.toLowerCase())).slice(0, 10).forEach(r => {
            searchResults.push({name: r.name, image: r.image, recipeId: r.id, type: "recipe"} as SearchResult)
        })

        if (searchResults.length < 3 && asyncSearchText.value === searchQuery.value) {
            asyncSearchResults.value.slice(0, 5).forEach(r => {
                if (searchResults.findIndex(x => x.recipeId == r.id) == -1) {
                    searchResults.push({name: r.name, image: r.image, recipeId: r.id, type: "recipe"})
                }
            })
        }

        searchResults.push({name: searchQuery.value, icon: 'fas fa-search', type: "link_advanced_search"} as SearchResult)

    } else {
        // show first 5 recipes by default

        // TODO special "quick links" if applicable
        // searchResults.push({name: 'Recent 1', icon: 'fas fa-history',} as SearchResult)
        // searchResults.push({name: 'Recent 2', icon: 'fas fa-history',} as SearchResult)
        // searchResults.push({name: 'Recent 3', icon: 'fas fa-history',} as SearchResult)

        searchResults.push({name: t('AllRecipes'), icon: 'fas fa-search', type: "link_advanced_search"} as SearchResult)

        flatRecipes.value.slice(0, 5).forEach(r => {
            searchResults.push({name: r.name, image: r.image, recipeId: r.id} as SearchResult)
        })
    }

    return searchResults
})

watch(dialog, (newValue) => {
    /**
     * since dialog has no opened event watch the variable and focus input after delay (nextTick/directly does not work)
     */
    resetSearch()
    asyncSearchResults.value = []
    if (newValue) loadFlatRecipes()
    setTimeout(() => {
        if (newValue) {
            let search = document.getElementById('id_global_search_input')
            if (search != null) {
                search.focus()
            }
        }
    }, 20)
})

watch(searchQuery, () => {
    /**
     * update selected result if search result length changes due to search_query changes
     */
    if (selectedResult.value >= searchResults.value.length) {
        selectedResult.value = searchResults.value.length - 1
    }
})

function handleKeydown(e: KeyboardEvent) {
    if (dialog.value) {
        if (e.key == 'ArrowUp') {
            selectedResult.value = Math.max(0, selectedResult.value - 1)
        }
        if (e.key == 'ArrowDown') {
            selectedResult.value = Math.min(searchResults.value.length, selectedResult.value + 1)
        }
        if (e.key == 'Enter') {
            goToSelectedRecipe(selectedResult.value)
        }
    } else {
        if (e.key == 'k' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            dialog.value = true
        }
    }
}

onMounted(() => {
    window.addEventListener('keydown', handleKeydown)
})

// the dialog is on every page and the whole recipe list is the biggest request a page makes: it is fetched the first time the search opens
let flatListRequested = false

function loadFlatRecipes() {
    if (flatListRequested) return
    flatListRequested = true
    flatListLoading.value = true
    api().apiRecipeFlatList().then(r => {
        flatRecipes.value = r
    }).catch(err => {
        flatListRequested = false
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }).finally(() => {
        flatListLoading.value = false
    })
}

/**
 * search for query on server after debounce
 */
watch(debouncedSearchQuery, (val) => {
    // an emptied box has nothing running: the search it replaced is aborted
    asyncLoading.value = val != null && val != ''
    if (val != null && val != '') {
        const requestSignal = signal.value
        // the results are names, no cards, so nothing needs the make now answer
        api().apiRecipeList({query: val, makenowBadge: false}, {signal: requestSignal}).then(r => {
            asyncSearchResults.value = r.results
            asyncSearchText.value = val
        }).catch(err => {
            if (!apiErrorInfo(err).aborted) {
                useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
            }
        }).finally(() => {
            // an aborted search ends after the one that replaced it has started
            if (!requestSignal.aborted) asyncLoading.value = false
        })
    }
})

onUnmounted(() => {
    window.removeEventListener('keydown', handleKeydown)
})

/**
 * determines the style for selected elements
 * @param index index of card to determine style for
 */
function cardVariant(index: number) {
    if (selectedResult.value == index) {
        return 'tonal'
    } else {
        return 'elevated'
    }
}

/**
 * open selected recipe
 */
function goToSelectedRecipe(index: number) {
    dialog.value = false
    let searchResult = searchResults.value[index]

    if (searchResult.type == 'link_advanced_search') {
        router.push({name: 'SearchPage', query: {'query': searchQuery.value}})
    } else {
        if (searchResult.recipeId != null) {
            router.push({name: 'RecipeViewPage', params: {'id': searchResult.recipeId}})
        }
    }


}
</script>


<style scoped>

</style>