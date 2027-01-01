<template>
    <template v-if="recipe.name == undefined">
        <v-skeleton-loader type="card" class="mt-md-4 rounded-0"></v-skeleton-loader>
        <v-skeleton-loader type="article" class="mt-2"></v-skeleton-loader>
        <v-skeleton-loader type="article" class="mt-2"></v-skeleton-loader>
        <v-skeleton-loader type="list-item-avatar-three-line" class="mt-2"></v-skeleton-loader>
        <v-skeleton-loader type="list-item-avatar-two-line"></v-skeleton-loader>
        <v-skeleton-loader type="list-item-avatar-three-line"></v-skeleton-loader>
    </template>

    <template v-if="recipe.name != undefined">

        <template v-if="mobile">

            <!-- mobile layout -->
            <!-- the actions of the name row, once it has scrolled away (labelled buttons for what is used while cooking) -->
            <recipe-quick-action-bar v-if="useUserPreferenceStore().isAuthenticated && !useUserPreferenceStore().isPrintMode"
                                     :target="nameRow" :recipe="recipe" :servings="servings" @update:recipe="recipe = ($event as Recipe)"></recipe-quick-action-bar>
            <v-card class="rounded-0">
                <div class="position-relative">
                    <recipe-image :recipe="recipe" width="100%" height="25vh" disable-lightbox
                                  :class="{'cursor-pointer': recipe.image}"
                                  :aria-label="$t('Recipe_Image')"
                                  @click="recipe.image && openGalleryLightbox(heroImageIndex)" />
                    <v-btn v-if="useUserPreferenceStore().isAuthenticated" icon="$edit" color="white" size="small"
                           variant="text" class="photo-edit-overlay-btn" data-test="photo-edit-overlay-btn"
                           :aria-label="$t('Edit_Photo')" :title="$t('Edit_Photo')"
                           @click.stop="contextMenuRef?.openPhotoEditor()"></v-btn>
                    <recipe-image-strip :images="recipe.images ?? []" :hero-index="heroImageIndex" @open-lightbox="openGalleryLightbox" class="hero-strip" />
                </div>

                <v-card>
                    <div ref="nameRow" class="d-flex align-center">
                    <span class="ps-2 text-headline-small  flex-grow-1 pa-1" style="min-width: 0" :class="{'text-truncate': !showFullRecipeName}" @click="showFullRecipeName = !showFullRecipeName">
                        {{ recipe.name }}
                    </span>
                        <recipe-context-menu :recipe="recipe" :servings="servings" context="view" ref="contextMenuRef" v-if="useUserPreferenceStore().isAuthenticated"
                                             @update:recipe="recipe = ($event as Recipe)"></recipe-context-menu>
                    </div>
                    <keywords-component variant="flat" class="ms-1" :keywords="recipe.keywords"></keywords-component>
                    <private-recipe-badge :users="recipe.shared" v-if="recipe._private"></private-recipe-badge>
                    <v-rating v-model="recipe.rating" size="x-small" v-if="recipe.rating" half-increments readonly></v-rating>
                    <recipe-planned-chip v-if="recipe.id && useUserPreferenceStore().isAuthenticated" :recipe="recipe" class="ms-2 mb-1"></recipe-planned-chip>
                    <v-sheet class="ps-2 text-disabled">
                        {{ recipe.description }}
                    </v-sheet>
                </v-card>
            </v-card>

            <v-card class="mt-1" v-if="showChipRow">
                <v-container>
                    <v-row class="text-center text-body-medium">
                        <v-col class="pt-1 pb-1" v-if="showWorkingTime">
                            <i class="fas fa-cogs fa-fw mr-1"></i> {{ recipe.workingTime }} {{ $t('min') }}<br/>
                            <div class="text-grey">{{ $t('WorkingTime') }}</div>
                        </v-col>
                        <v-col class="pt-1 pb-1" v-if="showWaitingTime">
                            <div><i class="fas fa-hourglass-half fa-fw mr-1"></i> {{ recipe.waitingTime }} {{ $t('min') }}</div>
                            <div class="text-grey">{{ $t('WaitingTime') }}</div>
                        </v-col>
                        <v-col class="pt-1 pb-1" v-if="deviceSettings.recipe_showServings">

                            <div class="cursor-pointer">
                                <i class="fas fa-sort-numeric-up fa-fw mr-1"></i> {{ servings }} <br/>
                                <div class="text-grey"><span v-if="displayServingsText">{{ displayServingsText }}</span><span v-else>{{ $t('Servings') }}</span></div>
                                <recipe-scaling-dialog :recipe="recipe" :number="servings" @confirm="(s: number) => {servings = s}" :title="$t('Servings')">
                                </recipe-scaling-dialog>
                            </div>
                        </v-col>
                    </v-row>
                </v-container>
            </v-card>
        </template>
        <!-- Desktop horizontal layout -->
        <template v-else>
            <v-row density="compact">
                <v-col cols="8">
                    <div class="position-relative">
                        <recipe-image :recipe="recipe" width="100%" height="40vh" :rounded="true" disable-lightbox
                                      :class="{'cursor-pointer': recipe.image}"
                                      :aria-label="$t('Recipe_Image')"
                                      @click="recipe.image && openGalleryLightbox(heroImageIndex)" />
                        <v-btn v-if="useUserPreferenceStore().isAuthenticated" icon="$edit" color="white" size="small"
                               variant="text" class="photo-edit-overlay-btn" data-test="photo-edit-overlay-btn"
                               :aria-label="$t('Edit_Photo')" :title="$t('Edit_Photo')"
                               @click.stop="contextMenuRef?.openPhotoEditor()"></v-btn>
                        <recipe-image-strip :images="recipe.images ?? []" :hero-index="heroImageIndex" @open-lightbox="openGalleryLightbox" class="hero-strip" />
                    </div>
                </v-col>
                <v-col cols="4">
                    <v-card class="h-100 d-flex flex-column">
                        <v-card-text class="flex-grow-1">
                            <div class="d-flex">
                                <h1 class="flex-column flex-grow-1">{{ recipe.name }}</h1>
                                <div class="d-flex align-center mb-auto mt-2" v-if="useUserPreferenceStore().isAuthenticated">
                                    <recipe-context-menu :recipe="recipe" :servings="servings" context="view" ref="contextMenuRef"
                                                         @update:recipe="recipe = ($event as Recipe)"></recipe-context-menu>
                                </div>
                            </div>
                            <p v-if="deviceSettings.recipe_showAuthor">
                                {{ $t('created_by') }} {{ recipe.createdBy.displayName }} ({{ DateTime.fromJSDate(recipe.createdAt).toLocaleString(DateTime.DATE_SHORT) }})
                            </p>
                            <p>
                                <i>{{ recipe.description }}</i>
                            </p>

                            <private-recipe-badge :users="recipe.shared" v-if="recipe._private"></private-recipe-badge>

                            <v-rating v-model="recipe.rating" size="x-small" v-if="recipe.rating" readonly></v-rating>

                            <keywords-component variant="flat" class="mt-4" :keywords="recipe.keywords"></keywords-component>

                            <recipe-planned-chip v-if="recipe.id && useUserPreferenceStore().isAuthenticated" :recipe="recipe" class="mt-2"></recipe-planned-chip>

                        </v-card-text>

                        <v-row class="text-center text-body-medium mb-1 flex-grow-0" v-if="showChipRow">
                            <v-col v-if="showWorkingTime">
                                <i class="fas fa-cogs fa-fw mr-1"></i> {{ recipe.workingTime }} {{ $t('min') }}<br/>
                                <div class="text-grey">{{ $t('WorkingTime') }}</div>
                            </v-col>
                            <v-col v-if="showWaitingTime">
                                <div><i class="fas fa-hourglass-half fa-fw mr-1"></i> {{ recipe.waitingTime }} {{ $t('min') }}</div>
                                <div class="text-grey">{{ $t('WaitingTime') }}</div>
                            </v-col>
                            <v-col v-if="deviceSettings.recipe_showServings">
                                <div class="cursor-pointer">
                                    <i class="fas fa-sort-numeric-up fa-fw mr-1"></i> {{ servings }} <br/>
                                    <div class="text-grey"><span v-if="displayServingsText">{{ displayServingsText }}</span><span v-else>{{ $t('Servings') }}</span></div>
                                    <recipe-scaling-dialog :recipe="recipe" :number="servings" @confirm="(s: number) => {servings = s}" :title="$t('Servings')">
                                    </recipe-scaling-dialog>
                                </div>
                            </v-col>
                        </v-row>

                    </v-card>

                </v-col>
            </v-row>
        </template>

        <template v-if="recipe.filePath && !useUserPreferenceStore().isPrintMode">
            <external-recipe-viewer class="mt-2" :recipe="recipe"></external-recipe-viewer>

            <v-card :title="$t('AI')" prepend-icon="$ai" :loading="fileApiLoading || loading" :disabled="fileApiLoading || loading || !useUserPreferenceStore().activeSpace.aiEnabled"
                    v-if="!recipe.internal">
                <v-card-text>
                    {{ $t('ConvertUsingAI') }}

                    <model-select model="AiProvider" v-model="selectedAiProvider">
                        <template #append>
                            <v-btn :aria-label="$t('AI')" :title="$t('AI')" @click="aiConvertRecipe()" icon="fa-solid fa-person-running" color="primary"></v-btn>
                        </template>
                    </model-select>
                    <v-spacer class="mt-10"></v-spacer>
                </v-card-text>
            </v-card>
        </template>

        <v-card class="mt-1"
                v-if="recipe.showIngredientOverview && !useUserPreferenceStore().isPrintMode">
            <steps-overview :steps="recipe.steps" :ingredient-factor="ingredientFactor" @scale="(factor: number) => {servings = (recipe.servings ?? 1) * factor}"></steps-overview>
        </v-card>

        <v-card class="mt-1" v-for="(step, index) in recipe.steps" :key="step.id" :ref="(el: any) => setStepElement(el, index)">
            <step-view v-model="recipe.steps[index]" :step-number="index+1" :ingredientFactor="ingredientFactor"
                       @scale="(factor: number) => {servings = (recipe.servings ?? 1) * factor}"></step-view>
        </v-card>

        <!-- on a phone a step's ingredients are above its instructions, out of view while they are read: a button brings them back in a sheet. It
             does not scroll with the page: it is shown while a step is on the screen (and the first ingredients have been scrolled off), and goes
             when none is -->
        <template v-if="mobile && hasStepIngredients && !useUserPreferenceStore().isPrintMode">
            <scroll-floating-bar>
                <scroll-peek-button edge="bottom" :shown="ingredientsButtonShown" data-test="step-ingredients-button" icon="fa-solid fa-list-ul" :label="$t('Ingredients')"
                                    @click="ingredientsSheet = true"></scroll-peek-button>
            </scroll-floating-bar>
            <step-ingredients-sheet v-model="ingredientsSheet" v-model:step-index="currentStep" :steps="recipe.steps" :ingredient-factor="ingredientFactor"
                                    @scale="(factor: number) => {servings = (recipe.servings ?? 1) * factor}"></step-ingredients-sheet>
        </template>

        <property-view v-model="recipe" :ingredientFactor="ingredientFactor"></property-view>

        <v-card class="mt-2" v-if="anyFootVisible" data-test="foot-card">
            <v-card-text>
                <v-row density="compact">
                    <v-col cols="12" :sm="(recipe.sourceUrl) ? 3 : 4" v-if="deviceSettings.recipe_showFootCreatedBy">
                        <v-card
                            variant="outlined"
                            :title="$t('CreatedBy')"
                            :subtitle="recipe.createdBy.displayName"
                            prepend-icon="fa-solid fa-user"
                            :to="(useUserPreferenceStore().isAuthenticated) ?  {name: 'SearchPage', query: {createdby: recipe.createdBy.id!}}: undefined">
                        </v-card>
                    </v-col>
                    <v-col cols="12" :sm="(recipe.sourceUrl) ? 3 : 4" v-if="deviceSettings.recipe_showFootCreatedDate">
                        <v-card
                            variant="outlined"
                            :title="$t('Created')"
                            :subtitle="DateTime.fromJSDate(recipe.createdAt).toLocaleString(DateTime.DATETIME_MED)"
                            prepend-icon="$create"
                            :to="(useUserPreferenceStore().isAuthenticated) ? {name: 'SearchPage', query: {createdon: DateTime.fromJSDate(recipe.createdAt).toISODate()}} : undefined">
                        </v-card>
                    </v-col>
                    <v-col cols="12" :sm="(recipe.sourceUrl) ? 3 : 4" v-if="deviceSettings.recipe_showFootUpdatedDate">
                        <v-card
                            variant="outlined"
                            :title="$t('Updated')"
                            :subtitle="DateTime.fromJSDate(recipe.updatedAt).toLocaleString(DateTime.DATETIME_MED)"
                            prepend-icon="$edit"
                            :to="(useUserPreferenceStore().isAuthenticated) ?  {name: 'SearchPage', query: {updatedon: DateTime.fromJSDate(recipe.updatedAt).toISODate()}}: undefined">
                        </v-card>
                    </v-col>
                    <v-col cols="12" :sm="(recipe.sourceUrl) ? 3 : 4" v-if="recipe.sourceUrl && deviceSettings.recipe_showFootImportedFrom">
                        <v-card
                            variant="outlined"
                            :title="$t('Imported_From')"
                            prepend-icon="$import">
                            <template #subtitle>
                                <a v-if="safeHref(recipe.sourceUrl)" :href="safeHref(recipe.sourceUrl)" target="_blank" style="overflow-wrap: anywhere;">{{ recipe.sourceUrl }}</a>
                                <span v-else style="overflow-wrap: anywhere;">{{ recipe.sourceUrl }}</span>
                            </template>
                        </v-card>
                    </v-col>
                </v-row>
            </v-card-text>
        </v-card>

        <recipe-activity :recipe="recipe" :servings="servings" v-if="useUserPreferenceStore().userSettings.comments" @cook-log-saved="refreshRecipeRating"></recipe-activity>

        <image-lightbox v-model="galleryLightbox" :images="galleryImageUrls" :start-index="galleryLightboxIndex" />
    </template>


</template>

<script setup lang="ts">

import {computed, onBeforeUnmount, onMounted, ref, watch} from 'vue'
import {AiProvider, ApiApi, Keyword, Recipe, Step} from "@/openapi"
import NumberScalerDialog from "@/components/inputs/NumberScalerDialog.vue"
import StepsOverview from "@/components/display/StepsOverview.vue";
import RecipeActivity from "@/components/display/RecipeActivity.vue";
import RecipeContextMenu from "@/components/inputs/RecipeContextMenu.vue";
import RecipeQuickActionBar from "@/components/display/RecipeQuickActionBar.vue";
import StepIngredientsSheet from "@/components/display/StepIngredientsSheet.vue";
import ScrollFloatingBar from "@/components/common/ScrollFloatingBar.vue";
import ScrollPeekButton from "@/components/common/ScrollPeekButton.vue";
import {useCurrentStep} from "@/composables/useCurrentStep";
import {barsCoverage, lowerHalf, useElementsInView} from "@/composables/useElementsInView";
import {useScrolledPast} from "@/composables/useScrolledPast";
import {bottomNavOffset} from "@/composables/useScrollChrome";
import RecipePlannedChip from "@/components/display/RecipePlannedChip.vue";
import KeywordsComponent from "@/components/display/KeywordsBar.vue";
import RecipeImage from "@/components/display/RecipeImage.vue";
import RecipeImageStrip from "@/components/display/RecipeImageStrip.vue";
import ImageLightbox from "@/components/display/ImageLightbox.vue";
import ExternalRecipeViewer from "@/components/display/ExternalRecipeViewer.vue";
import {useWakeLock} from "@vueuse/core";
import StepView from "@/components/display/StepView.vue";
import {DateTime} from "luxon";
import PropertyView from "@/components/display/PropertyView.vue";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore.ts";
import {useFileApi} from "@/composables/useFileApi.ts";
import {safeHref} from "@/utils/url_utils";
import PrivateRecipeBadge from "@/components/display/PrivateRecipeBadge.vue";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import RecipeScalingDialog from "@/components/dialogs/RecipeScalingDialog.vue";
import {useDisplay} from "vuetify";

const {mobile} = useDisplay()
const {request, release} = useWakeLock()
const {doAiImport, fileApiLoading} = useFileApi()

const loading = ref(false)
// Both mobile and desktop layouts render their own <recipe-context-menu> (mutually exclusive via
// v-if/v-else), so one ref safely targets whichever is mounted - the persistent photo-edit icon
// overlaid on the hero image triggers the dialog through it (#10 follow-up: a menu item alone
// wasn't discoverable enough).
const contextMenuRef = ref<InstanceType<typeof RecipeContextMenu> | null>(null)
// recipe-context-menu's `update:recipe` is typed Recipe|RecipeOverview since it's also used from
// overview contexts (cards/lists) - this component only ever renders a full Recipe, so the two
// `recipe = ($event as Recipe)` handlers below narrow it back.
const recipe = defineModel<Recipe>({required: true})
const props = defineProps<{
    servings?: number,
}>()

const servings = ref(props.servings ?? recipe.value.servings ?? 1)
const showFullRecipeName = ref(false)
// the recipe's name row on a phone: the action bar is there once it has scrolled out of view
const nameRow = ref<HTMLElement | null>(null)

// the phone's ingredients button: the step the reader is in, and the sheet of its ingredients
const stepElements = ref<(HTMLElement | null)[]>([])
const {current: currentStep} = useCurrentStep(stepElements)
// (the app bar and the bottom navigation cover the window: a step under them is not one the reader sees)
const barsCovering = () => barsCoverage(stepElements.value.find(Boolean) ?? document.body, bottomNavOffset.value)
const windowHeight = ref(window.innerHeight)
const updateWindowHeight = () => { windowHeight.value = window.innerHeight }
onMounted(() => window.addEventListener('resize', updateWindowHeight))
onBeforeUnmount(() => window.removeEventListener('resize', updateWindowHeight))
const stepsInView = useElementsInView(stepElements, () => lowerHalf(barsCovering(), windowHeight.value))
// the button brings back ingredients that have been scrolled off: until the first one has gone it is of no use (one is enough: the reader
// wants the others back too). Steps that do not show their ingredients have nothing to wait for
const firstIngredients = ref<HTMLElement | null>(null)
watch(stepElements, steps => {
    firstIngredients.value = steps.map(step => step?.querySelector<HTMLElement>('.step-ingredients [data-test="ingredient-item"], .step-ingredients tr')).find(Boolean) ?? null
}, {immediate: true, flush: 'post', deep: true})
const firstIngredientsGone = useScrolledPast(firstIngredients, barsCovering)
const ingredientsButtonShown = computed(() => stepsInView.value && (firstIngredients.value == null || firstIngredientsGone.value))
const ingredientsSheet = ref(false)
const hasStepIngredients = computed(() => (recipe.value.steps ?? []).some(step => step.ingredients?.length))

function setStepElement(component: any, index: number) {
    stepElements.value[index] = component?.$el ?? null
}

const deviceSettings = useUserPreferenceStore().deviceSettings

// a time that was never entered is zero and gets no chip
const showWorkingTime = computed(() => deviceSettings.recipe_showTimeChips && !!recipe.value.workingTime)
const showWaitingTime = computed(() => deviceSettings.recipe_showTimeChips && !!recipe.value.waitingTime)
const showChipRow = computed(() => showWorkingTime.value || showWaitingTime.value || deviceSettings.recipe_showServings)

const displayServingsText = computed(() => {
    const t = recipe.value.servingsText
    if (!t) return ''
    return t.trim().toLowerCase() === 'none' ? '' : t
})

const anyFootVisible = computed(() =>
    deviceSettings.recipe_showFootCreatedBy ||
    deviceSettings.recipe_showFootCreatedDate ||
    deviceSettings.recipe_showFootUpdatedDate ||
    (deviceSettings.recipe_showFootImportedFrom && !!recipe.value.sourceUrl)
)

const galleryLightbox = ref(false)
const galleryLightboxIndex = ref(0)

const galleryImageUrls = computed(() =>
    (recipe.value.images ?? []).map(img => typeof img.file === 'string' ? img.file : '').filter(Boolean)
)

const heroImageIndex = computed(() => {
    const index = (recipe.value.images ?? []).findIndex(img => img.isPrimary)
    return index === -1 ? 0 : index
})

function openGalleryLightbox(index: number) {
    galleryLightboxIndex.value = index
    galleryLightbox.value = true
}

/**
 * After a CookLog is created or updated the backend recalculates the recipe's
 * aggregate rating. Refetch so the header stars update immediately.
 */
function refreshRecipeRating() {
    if (!recipe.value.id) return
    new ApiApi().apiRecipeRetrieve({id: recipe.value.id}).then(fresh => {
        // rating is server-managed (readonly) on the generated type, but this is a deliberate
        // sync of the local cache to the server's freshly recalculated aggregate rating.
        ;(recipe.value as any).rating = fresh.rating
    }).catch(() => {
        // swallow — stale rating is acceptable vs. error toast
    })
}

const selectedAiProvider = ref<undefined | AiProvider>(useUserPreferenceStore().activeSpace.aiDefaultProvider ?? undefined)

/**
 * factor for multiplying ingredient amounts based on recipe base servings and user selected servings
 */
const ingredientFactor = computed(() => {
    return servings.value / ((recipe.value.servings != undefined) ? Math.max(recipe.value.servings, 1) : 1)
})

/**
 * change servings when recipe servings are changed
 */
if (props.servings === undefined) {
    watch(() => recipe.value.servings, () => {
        if (recipe.value.servings) {
            servings.value = recipe.value.servings
        }
    })
}

// keep the screen on while viewing a recipe, unless this device has that switched off
watch(() => deviceSettings.recipe_keepScreenOn, on => {
    if (on) request("screen")
    else release()
})
onMounted(() => {
    if (deviceSettings.recipe_keepScreenOn) request("screen")
})

onBeforeUnmount(() => {
    // allow screen to turn off after leaving the recipe page
    release()
})

/**
 * converts the recipe into an internal recipe using AI
 */
function aiConvertRecipe() {
    if (selectedAiProvider.value == undefined) {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, "No AI Provider selected")
        return
    }

    let api = new ApiApi()

    doAiImport(selectedAiProvider.value.id!, null, '', String(recipe.value.id!)).then(r => {
        if (r.recipe) {
            recipe.value.internal = true
            // r.recipe is SourceImportRecipe (the scrape-preview schema) - see the cast note in
            // RecipeImportPage.vue's doListImport() for why steps/keywords structurally satisfy Recipe.
            recipe.value.steps = r.recipe.steps as unknown as Step[]
            recipe.value.keywords = r.recipe.keywords as unknown as Keyword[] | undefined
            recipe.value.servings = r.recipe.servings
            recipe.value.servingsText = r.recipe.servingsText
            recipe.value.workingTime = r.recipe.workingTime
            recipe.value.waitingTime = r.recipe.waitingTime

            servings.value = r.recipe.servings ?? 1
            loading.value = true

            api.apiRecipeUpdate({id: recipe.value.id!, recipe: recipe.value}).then(r => {
                recipe.value = r
            }).catch(err => {
                useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
            }).finally(() => {
                loading.value = false
            })

        } else {
            useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, [r.error, r.msg])
        }

    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    })

}

</script>

<style scoped>

.hero-strip {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    z-index: 1;
}

/* Top-right so it never collides with .hero-strip's full-width thumbnail row at the bottom.
   Dark scrim (matching RecipeImageStrip's own rgba chrome) so the icon stays legible over any
   photo, not just ones with a light area in that corner. */
.photo-edit-overlay-btn {
    position: absolute;
    top: 8px;
    right: 8px;
    z-index: 2;
    background: rgba(var(--v-shadow-color), 0.5);
    border-radius: 50%;
}
</style>