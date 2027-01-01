<template>
    <template v-if="loading || recipes.length > 0">
        <v-row justify="space-between">
            <v-col>
                <h4 @click="openSearch()" class="cursor-pointer">
                    <i :class="icon + ' fa-fw'"></i> {{ title }}
                    <span class="ms-2 text-body-medium">{{ $t('More') }} <i class="fa-solid fa-chevron-right"></i></span></h4>
            </v-col>
        </v-row>

        <v-row class="mt-0" v-if="recipeWindows.length > 0">
            <v-col>
                <v-window show-arrows class="home-carousel">
                    <v-window-item v-for="(w, i) in recipeWindows" :key="i" class="pt-1 pb-1">
                        <v-row density="compact">
                            <v-col class="pr-0 pl-0" :style="cardColStyle" v-for="r in w" :key="r.id">
                                <recipe-card :recipe="r" :show_description="true" :show-keywords="true"></recipe-card>
                            </v-col>
                        </v-row>
                    </v-window-item>
                </v-window>
            </v-col>
        </v-row>

        <v-row v-if="(skeletons ?? 0) > 0 && loading">
            <v-col>
                <v-window>
                    <v-window-item>
                        <v-row>
                            <v-col v-for="n in skeletons" :key="n">
                                <v-skeleton-loader :elevation="3" type="card"></v-skeleton-loader>
                            </v-col>
                        </v-row>
                    </v-window-item>
                </v-window>
            </v-col>
        </v-row>
    </template>
</template>


<script lang="ts" setup>
import {computed, onMounted, ref, watch} from 'vue'
import RecipeCard from "@/components/display/RecipeCard.vue";
import {useDisplay} from "vuetify";
import {ApiApi, ApiRecipeListRequest, Recipe, RecipeOverview} from "@/openapi";
import {api} from "@/api/client";
import {homePageCols} from "@/utils/breakpoint_utils";
import {getOrMintStoredSeed, mintSeed} from "@/utils/randomSeed";
import {useI18n} from "vue-i18n";
import {DateTime} from "luxon";
import {useRouter} from "vue-router";
import type {StartPageSectionMode} from "@/types/settings";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";

const MODE_CONFIG: Record<StartPageSectionMode, { icon: string, label: string }> = {
    meal_plan: {icon: 'fa-solid fa-calendar-days', label: 'Meal_Plan'},
    recent: {icon: 'fa-solid fa-eye', label: 'Recently_Viewed'},
    random: {icon: 'fa-solid fa-dice', label: 'Random Recipes'},
    new: {icon: 'fa-solid fa-calendar-alt', label: 'New'},
    rating: {icon: 'fa-solid fa-star', label: 'Rating'},
    keyword: {icon: 'fa-solid fa-tags', label: 'Keyword'},
    created_by: {icon: 'fa-solid fa-user', label: 'Created_By'},
    books: {icon: 'fa-solid fa-book', label: 'Recipe_Book'},
    food: {icon: 'fa-solid fa-carrot', label: 'Food'},
    saved_search: {icon: 'fa-solid fa-filter', label: 'Saved_Filter'},
}

// Modes that fetch a single entity by filterId and query recipes by that entity
type EntityConfig = {
    retrieve: (api: ApiApi, id: number) => Promise<{id?: number, name?: string, label?: string, displayName?: string}>
    param: keyof ApiRecipeListRequest
}

const ENTITY_MODES: Partial<Record<StartPageSectionMode, EntityConfig>> = {
    keyword: {retrieve: (api, id) => api.apiKeywordRetrieve({id}), param: 'keywords'},
    food: {retrieve: (api, id) => api.apiFoodRetrieve({id}), param: 'foods'},
    created_by: {retrieve: (api, id) => api.apiUserRetrieve({id}), param: 'createdby'},
}

const props = withDefaults(defineProps<{
    mode: StartPageSectionMode
    skeletons?: number
    filterId?: number
    // Per-section "randomize" toggle (D09). Defaults ON, so a section shows a random slice of
    // its recipes rather than a fixed one. (Vue casts an absent Boolean prop to false, so the
    // default is set explicitly here — a section whose stored `randomize` is undefined stays on.)
    // Only meaningful for the sample modes below; recent/new are date-ordered and `random` is
    // always random.
    randomize?: boolean
    // Distinguishes sections of the same mode (the default layout has two Random sections) so
    // each keeps its own stored seed; falls back to the mode.
    seedKey?: string
}>(), {
    randomize: true,
})

// Modes whose recipe order is arbitrary, so a random sample is useful. `recent`/`new`
// (date-ordered) and `random` (already random) are excluded.
const RANDOMIZABLE_MODES = new Set<StartPageSectionMode>(['rating', 'keyword', 'food', 'books', 'saved_search', 'created_by'])
const useRandom = computed(() => props.randomize && RANDOMIZABLE_MODES.has(props.mode))

const {t} = useI18n()
const router = useRouter()
// taken here, inside setup: the store cannot be created from the callback of a request
const messageStore = useMessageStore()
const {name} = useDisplay()

const client = api()
const deviceSettings = useUserPreferenceStore().deviceSettings

// the random sample of this window, so loading again (a setting changed) shows the same recipes
const sampleSeed = mintSeed()
// every load is a run; the answer of an older run must not replace that of a newer one
let latestRun = 0
const loading = ref(true)
const recipes = ref<(Recipe | RecipeOverview)[]>([])
const entityName = ref('')

const queryParams = ref<Record<string, string | number | number[]>>({})

const title = computed(() => entityName.value || t(MODE_CONFIG[props.mode].label))
const icon = computed(() => MODE_CONFIG[props.mode].icon)
const numberOfCols = computed(() => homePageCols(name.value))
// Keep every card at one column width. flex-basis MUST be 0 (not the column %):
// a non-zero basis plus the inter-card gaps overflows the row and wraps the last
// card to a second line. With basis 0 the cards distribute the row evenly (no
// wrap); flex-grow fills a full row, and max-width caps each at exactly one column
// width so a window with fewer recipes than columns leaves trailing space instead
// of stretching a lone card across the row (the reported bug). A computed style is
// used rather than a `cols` prop because homePageCols can return 5 (xl), not a
// 12-grid divisor. At xs (1 col) the cap is 100% → a phone card fills the width.
const cardColStyle = computed(() => {
    const width = 100 / numberOfCols.value
    return {flex: '1 1 0%', maxWidth: `${width}%`}
})

onMounted(() => {
    loadRecipes()
})

// the API client asks for make now while the badge is on, the cards on screen only follow when loaded again
watch(() => deviceSettings.card_showMakeNowBadge, () => loadRecipes())

/**
 * Fetch a single entity by ID, set display name, then query recipes filtered by that entity.
 */
function loadEntitySection(requestParameters: ApiRecipeListRequest, isCurrent: () => boolean) {
    const config = ENTITY_MODES[props.mode]
    if (!config) return

    if (props.filterId) {
        config.retrieve(client, props.filterId).then((r) => {
            entityName.value = r.label ?? r.displayName ?? r.name ?? ''
            if (config.param === 'createdby') {
                requestParameters.createdby = r.id
            } else {
                (requestParameters as any)[config.param] = [r.id!]
            }
            queryParams.value = {[config.param]: r.id!}
            doRecipeRequest(requestParameters, isCurrent)
        }).catch((err) => failLoad(err, isCurrent))
    } else if (props.mode === 'keyword') {
        client.apiKeywordList({random: "true", limit: "1"}).then((r) => {
            if (r.count > 0) {
                entityName.value = r.results[0].label ?? r.results[0].name ?? ''
                requestParameters.keywords = [r.results[0].id!]
                queryParams.value = {keywords: r.results[0].id!}
                doRecipeRequest(requestParameters, isCurrent)
            } else {
                loading.value = false
            }
        }).catch((err) => failLoad(err, isCurrent))
    } else if (props.mode === 'created_by') {
        client.apiUserList({}).then((r) => {
            if (r.length > 0) {
                const user = r[Math.floor(Math.random() * r.length)]
                entityName.value = t('CreatedBy') + ' ' + user.displayName
                requestParameters.createdby = user.id
                // recipe-order randomness is applied centrally via useRandom (D09); the random
                // USER pick above stays regardless so the section still rotates whom it features.
                queryParams.value = {createdby: user.id!}
                doRecipeRequest(requestParameters, isCurrent)
            } else {
                loading.value = false
            }
        }).catch((err) => failLoad(err, isCurrent))
    } else {
        loading.value = false
    }
}

/**
 * report a failed request and end the loading state, unless a newer run has taken over. Without recipes the
 * section is then hidden, after a failed reload it keeps the ones it has
 */
function failLoad(err: unknown, isCurrent: () => boolean) {
    if (!isCurrent()) return
    loading.value = false
    messageStore.addError(ErrorMessageType.FETCH_ERROR, err)
}

function loadRecipes() {
    const run = ++latestRun
    const isCurrent = () => run === latestRun
    const requestParameters = {pageSize: 16} as ApiRecipeListRequest

    // Randomize the sample for the applicable modes (D09). `books` builds its own requests in
    // loadBooksSection, so it applies the flag there; the rest flow through requestParameters.
    if (useRandom.value) {
        // ApiRecipeListRequest.random is generated as `boolean`, but every other endpoint's `random`
// param (and this component's own existing test) uses the string 'true' - matches the actual
// wire contract; typed here rather than changed to avoid altering the generated client.
requestParameters.random = 'true' as any
        requestParameters.seed = sampleSeed
    }

    switch (props.mode) {
        case 'recent':
            requestParameters.numRecent = 16
            queryParams.value = {ordering: '-lastviewed'}
            break
        case 'random':
            // ApiRecipeListRequest.random is generated as `boolean`, but every other endpoint's `random`
// param (and this component's own existing test) uses the string 'true' - matches the actual
// wire contract; typed here rather than changed to avoid altering the generated client.
requestParameters.random = 'true' as any
            requestParameters.seed = getOrMintStoredSeed(`home:${props.seedKey ?? props.mode}`)
            queryParams.value = {ordering: 'random', seed: requestParameters.seed}
            break
        case 'new':
            requestParameters._new = true
            requestParameters.sortOrder = '-created_at'
            // "More" must surface the SAME set as this section (#4646): the
            // section shows the backend `_new` flag = created within 7 days, so
            // the link filters on the same 7-day window. Emit `createdon_gte`
            // (snake_case) + `ordering` — the keys SearchPage's useUrlFilters
            // hydrates; the previous `createdonGte`/`sortOrder` were silently
            // dropped, so "More" returned the entire catalog.
            queryParams.value = {ordering: '-created_at', createdon_gte: DateTime.now().minus({days: 7}).toISODate()}
            break
        case 'rating': {
            const minRating = props.filterId ?? 4
            requestParameters.rating = minRating
            queryParams.value = {ratingGte: minRating}
            break
        }
        case 'saved_search':
            if (props.filterId) {
                client.apiCustomFilterRetrieve({id: props.filterId}).then((r) => {
                    entityName.value = r.name
                    requestParameters.filter = props.filterId
                    queryParams.value = {}
                    doRecipeRequest(requestParameters, isCurrent)
                }).catch((err) => failLoad(err, isCurrent))
            } else {
                console.debug(`[StartPage] saved_search section has no filterId, skipping`)
                loading.value = false
            }
            return
        case 'books':
            loadBooksSection(isCurrent)
            return
        default:
            // keyword, food, created_by — entity-based modes
            loadEntitySection(requestParameters, isCurrent)
            return
    }
    doRecipeRequest(requestParameters, isCurrent)
}

/**
 * Load a `books` section. A RecipeBook can hold manual entries and/or be backed by a saved search
 * (RecipeBook.filter). The `books` recipe filter only matches manual RecipeBookEntry rows, so a
 * saved-search-only book would render empty here. Mirror BookViewPage: also pull the filter's
 * recipes and merge (deduped), so the home preview shows the book's full contents.
 */
function loadBooksSection(isCurrent: () => boolean) {
    if (!props.filterId) {
        loading.value = false
        return
    }
    client.apiRecipeBookRetrieve({id: props.filterId}).then((book) => {
        entityName.value = book.name ?? ''
        // "More" jumps to the filter for a saved-search-backed book (its dynamic content), else
        // to the book's manual entries.
        queryParams.value = book.filter ? {filter: book.filter.id!} : {books: book.id!}

        const randomFlag = useRandom.value ? {random: 'true' as any, seed: sampleSeed} : {}
        const requests = [client.apiRecipeList({books: [book.id!], pageSize: 16, ...randomFlag})]
        if (book.filter) {
            requests.push(client.apiRecipeList({filter: book.filter.id, pageSize: 16, ...randomFlag}))
        }
        Promise.all(requests).then((results) => {
            if (!isCurrent()) return
            const seen = new Set<number>()
            const merged: (Recipe | RecipeOverview)[] = []
            for (const res of results) {
                for (const rec of res.results) {
                    if (rec.id != null && !seen.has(rec.id)) {
                        seen.add(rec.id)
                        merged.push(rec)
                    }
                }
            }
            recipes.value = merged.slice(0, 16)
        }).catch((err) => failLoad(err, isCurrent)).finally(() => { if (isCurrent()) loading.value = false })
    }).catch((err) => failLoad(err, isCurrent))
}

/**
 * actual request function requesting the recipes from the server based on the given parameters
 * @param params
 */
function doRecipeRequest(params: ApiRecipeListRequest, isCurrent: () => boolean) {
    client.apiRecipeList(params).then((r) => {
        if (!isCurrent()) return
        if (props.mode == 'new') {
            recipes.value = r.results.filter(r => r._new)
        } else if (props.mode == 'recent') {
            // `recent` is listed in RecipeOverviewSerializer's read_only_fields but was never
            // added to Meta.fields, so the backend never actually sends it - this filter is a
            // pre-existing no-op (recent filtering already happens server-side via `numRecent`
            // above). Cast to preserve the exact current behavior rather than guessing a fix
            // for a backend field that was never wired up.
            recipes.value = r.results.filter(r => (r as any).recent != "0")
        } else {
            recipes.value = r.results
        }
    }).catch((err) => failLoad(err, isCurrent)).finally(() => {
        if (isCurrent()) loading.value = false
    })
}

/**
 * split the list of recipes into windows for display based on column count
 */
let recipeWindows = computed(() => {
    let windows = []
    let current_window = []
    for (const [i, r] of recipes?.value.entries()) {
        current_window.push(r)

        if (i % numberOfCols.value == numberOfCols.value - 1) {
            if (current_window.length > 0) {
                windows.push(current_window)
            }
            current_window = []
        }
    }
    if (current_window.length > 0) {
        windows.push(current_window)
    }
    return windows
})

/**
 * open the advanced search page with the fitting query parameters
 */
function openSearch() {
    router.push({name: 'SearchPage', query: queryParams.value})
}

</script>

<style scoped>
/* the arrows lie over the cards: raised towards the picture, wider to hit, and see-through (user's sizes: 20% higher, 20% wider, 50%) */
.home-carousel :deep(.v-window__controls) {
    transform: translateY(-20%);
}

.home-carousel :deep(.v-window__controls .v-btn) {
    width: calc((var(--v-btn-height) + 12px) * 1.2);
    opacity: 0.5;
}
</style>