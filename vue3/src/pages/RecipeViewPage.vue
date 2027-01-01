<template>
    <v-container :class="{'ps-0 pe-0 pt-0': mobile}">
        <v-defaults-provider :defaults="(useUserPreferenceStore().isPrintMode ? {VCard: {variant: 'flat'}} : {})">


           <template v-if="!loadError">
               <recipe-view v-model="recipe" :servings="servings"></recipe-view>

               <div class="mt-2" v-if="isShared && Object.keys(recipe).length > 0">
                   <import-tandoor-dialog></import-tandoor-dialog>
               </div>
           </template>

           <state-block v-else data-test="recipe-not-found" :state="loadError === 'notfound' ? 'notfound' : 'error'">
               <v-btn :to="{name: 'SearchPage'}" color="primary" variant="tonal">{{ $t('Recipes') }}</v-btn>
           </state-block>
        </v-defaults-provider>

    </v-container>

</template>

<script setup lang="ts">
import StateBlock from "@/components/common/StateBlock.vue";
import {computed, onMounted, ref, watch} from 'vue'
import {ApiRecipeRetrieveRequest, Recipe, ViewLog} from "@/openapi";
import {api} from "@/api/client";
import RecipeView from "@/components/display/RecipeView.vue";
import {useDisplay} from "vuetify";
import {useTitle, useUrlSearchParams} from "@vueuse/core";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import ImportTandoorDialog from "@/components/dialogs/ImportTandoorDialog.vue";
import {useLatestRequest} from "@/composables/useLatestRequest";

const props = defineProps({
    id: {type: String, required: true}
})

const params = useUrlSearchParams('history')
const {mobile} = useDisplay()
const title = useTitle()
const messageStore = useMessageStore()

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
const loadError = ref<null | 'notfound' | 'error'>(null)

watch(() => props.id, () => {
    refreshData(props.id)
})

onMounted(() => {
    refreshData(props.id)
})

const startLoad = useLatestRequest()

function refreshData(recipeId: string) {
    const isLatest = startLoad()
    recipe.value = {} as Recipe
    loadError.value = null

    // id is a String route-param prop; the generated request type wants number but the wire
    // format is identical either way (the Raw method String()-interpolates it into the URL) -
    // matches the existing, tested call shape. Cast, don't coerce.
    let requestParameters: ApiRecipeRetrieveRequest = {id: props.id as unknown as number}
    if (isShared.value) {
        requestParameters.share = params.share as string
    }

    api().apiRecipeRetrieve(requestParameters).then(r => {
        if (!isLatest()) return
        recipe.value = r
        title.value = recipe.value.name

        setTimeout(() => {
            if (useUserPreferenceStore().isPrintMode) {
                window.print()
            }
        }, 500)

        if (useUserPreferenceStore().isAuthenticated) {
            api().apiViewLogCreate({viewLog: {recipe: Number(recipeId)} as ViewLog})
        }
    }).catch(err => {
        if (!isLatest()) return
        // a request that never reached the server has no response
        if (err.response?.status == 403) {
            // TODO maybe redirect to login if fails with 403? or conflict with group/sapce system?
        } else if (err.response?.status == 404) {
            // no toast here: the not-found card below already communicates this
            // permanently, and on mobile the transient toast covers the card's
            // recovery button for several seconds, genuinely blocking pointer input
            loadError.value = 'notfound'
        } else {
            loadError.value = 'error'
            messageStore.addError(ErrorMessageType.FETCH_ERROR, err)
        }
    })
}

</script>

<style scoped>

</style>