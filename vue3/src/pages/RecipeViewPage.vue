<template>
    <v-container :class="{'ps-0 pe-0 pt-0': mobile}">
        <v-defaults-provider :defaults="(useUserPreferenceStore().isPrintMode ? {VCard: {variant: 'flat'}} : {})">


           <template v-if="!loadError">
               <recipe-view v-model="recipe" :servings="servings"></recipe-view>

               <div class="mt-2" v-if="isShared && Object.keys(recipe).length > 0">
                   <import-tandoor-dialog></import-tandoor-dialog>
               </div>
           </template>

           <state-block v-else data-test="recipe-not-found" :state="loadError" role="status">
               <v-btn v-if="loadError === 'error'" class="me-2" color="primary" data-test="recipe-retry" @click="recipeRead.retry()">{{ $t('Retry') }}</v-btn>
               <v-btn :to="{name: 'SearchPage'}" color="primary" variant="tonal">{{ $t('Recipes') }}</v-btn>
           </state-block>
        </v-defaults-provider>

    </v-container>

</template>

<script setup lang="ts">
import StateBlock from "@/components/common/StateBlock.vue";
import {computed, onMounted, ref, toRaw, watch} from 'vue'
import {ApiRecipeRetrieveRequest, Recipe, ViewLog} from "@/openapi";
import {api} from "@/api/client";
import RecipeView from "@/components/display/RecipeView.vue";
import {useDisplay} from "vuetify";
import {useTitle, useUrlSearchParams} from "@vueuse/core";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import ImportTandoorDialog from "@/components/dialogs/ImportTandoorDialog.vue";
import {useApiRequest} from "@/composables/useApiRequest";
import {apiErrorInfo} from "@/utils/apiError";

const props = defineProps({
    id: {type: String, required: true}
})

const params = useUrlSearchParams('history')
const {mobile} = useDisplay()
const title = useTitle()

const isShared = computed(() => {
    return params.share && typeof params.share == "string"
})

const servings = computed(() => {
    const value = params.servings
    if (!value) return undefined
    const parsed = parseInt(value as string, 10)
    return parsed > 0 ? parsed : undefined
})

const recipe = ref({} as Recipe)

// no toast on a 404 (useApiRequest): the not-found card communicates it permanently, and on mobile a transient toast covers the card's
// recovery button for several seconds, genuinely blocking pointer input
// TODO maybe redirect to login if fails with 403? or conflict with group/sapce system?
const recipeRead = useApiRequest(async (_signal, request: ApiRecipeRetrieveRequest) => {
    return {recipe: await api().apiRecipeRetrieve(request), recipeId: Number(request.id)}
}, {keep: 'clear'})

const loadError = computed(() => {
    if (recipeRead.state !== 'error') return null
    return apiErrorInfo(recipeRead.error).status === 404 ? 'notfound' : 'error'
})

watch(() => recipeRead.data, answer => {
    if (!answer) return
    const {recipe: loaded, recipeId} = toRaw(answer)
    recipe.value = loaded
    title.value = loaded.name

    setTimeout(() => {
        if (useUserPreferenceStore().isPrintMode) {
            window.print()
        }
    }, 500)

    if (useUserPreferenceStore().isAuthenticated) {
        // someone reading through a share link is refused the log, which is no failure of the page
        api().apiViewLogCreate({viewLog: {recipe: recipeId} as ViewLog}).catch(() => {})
    }
}, {flush: 'sync'})

watch(() => props.id, () => {
    refreshData(props.id)
})

onMounted(() => {
    refreshData(props.id)
})

function refreshData(recipeId: string) {
    recipe.value = {} as Recipe

    // id is a String route-param prop; the generated request type wants number but the wire
    // format is identical either way (the Raw method String()-interpolates it into the URL) -
    // matches the existing, tested call shape. Cast, don't coerce.
    let requestParameters: ApiRecipeRetrieveRequest = {id: recipeId as unknown as number}
    if (isShared.value) {
        requestParameters.share = params.share as string
    }

    recipeRead.run(requestParameters)
}

</script>

<style scoped>

</style>