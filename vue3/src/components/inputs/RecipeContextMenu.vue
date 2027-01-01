<template>
    <v-btn v-if="props.context === 'view'" variant="text" :size="props.size"
           class="d-print-none" prepend-icon="$pantry" @click="openUseUp">
        {{ $t('UseUp') }}
    </v-btn>
    <!-- the recipe view's action bar: the actions used while cooking as labelled buttons, then the menu (which has everything) -->
    <template v-if="props.context === 'bar'">
        <v-btn v-if="isVisible('edit')" data-test="quick-edit" stacked variant="text" size="small" class="text-none d-print-none flex-grow-1"
               prepend-icon="$edit" :to="{ name: 'ModelEditPage', params: {model: 'recipe', id: recipe.id} }">{{ $t('Edit') }}</v-btn>
        <v-btn v-if="isVisible('shopping')" data-test="quick-shopping" stacked variant="text" size="small" class="text-none d-print-none flex-grow-1"
               prepend-icon="$shopping" @click="shoppingDialog = true">{{ $t('Shopping') }}</v-btn>
        <v-btn data-test="quick-cooklog" stacked variant="text" size="small" class="text-none d-print-none flex-grow-1"
               prepend-icon="fa-solid fa-utensils" @click="logCookingDialog = true">{{ $t('Log_Cooking') }}</v-btn>
        <v-btn v-if="isVisible('plan')" data-test="quick-plan" stacked variant="text" size="small" class="text-none d-print-none flex-grow-1"
               prepend-icon="$mealplan" @click="mealPlanDialog = true">{{ $t('Meal_Plan') }}</v-btn>
    </template>
    <v-btn icon="$menu" variant="plain" :size="props.size" class="d-print-none" :aria-label="$t('Actions')" :title="$t('Actions')">
        <v-icon icon="$menu"></v-icon>
        <v-menu activator="parent" close-on-content-click>
            <v-list density="compact" class="pt-1 pb-1">
                <v-list-item v-if="isVisible('edit')"
                             :to="{ name: 'ModelEditPage', params: {model: 'recipe', id: recipe.id} }" prepend-icon="$edit">
                    {{ $t('Edit') }}
                </v-list-item>
                <v-list-item v-if="props.context === 'card'"
                             prepend-icon="fa-solid fa-eye" @click="emit('preview')">
                    {{ $t('Preview') }}
                </v-list-item>
                <v-list-item v-if="isVisible('plan')"
                             prepend-icon="$mealplan" @click="mealPlanDialog = true">
                    {{ $t('Add_to_Plan') }}
                </v-list-item>
                <v-list-item v-if="isVisible('shopping')"
                             prepend-icon="$shopping" link @click="shoppingDialog = true">
                    {{ $t('Add_to_Shopping') }}
                </v-list-item>
                <v-list-item v-if="isVisible('book')"
                             prepend-icon="fa-solid fa-book-bookmark" @click="editBooksDialog = true">
                    {{ $t('Edit_Books') }}
                </v-list-item>
                <v-list-item v-if="isVisible('cooklog') && props.context === 'card'"
                             prepend-icon="fa-solid fa-utensils" @click="logCookingDialog = true">
                    {{ $t('Log_Cooking') }}
                </v-list-item>
                <v-list-item v-if="isVisible('photo') && (props.context === 'card' || props.context === 'view')"
                             prepend-icon="fa-solid fa-image" @click="openPhotoEditor">
                    {{ $t('Edit_Photo') }}
                </v-list-item>
                <v-list-item v-if="isVisible('properties')"
                             :to="{ name: 'PropertyEditorPage', query: {recipe: recipe.id} }" prepend-icon="fa-solid fa-table" link>
                    {{ $t('Property_Editor') }}
                </v-list-item>
                <v-list-item v-if="isVisible('share')"
                             prepend-icon="fa-solid fa-share-nodes" link @click="shareDialog = true">
                    {{ $t('Share') }}
                </v-list-item>
                <v-list-item v-if="isVisible('export')"
                             prepend-icon="fa-solid fa-file-export" @click="exportRecipe()" :disabled="exportLoading">
                    {{ $t('Export') }}
                    <template #append>
                        <v-progress-circular v-if="exportLoading" indeterminate size="small"></v-progress-circular>
                    </template>
                </v-list-item>
                <v-list-item v-if="isVisible('duplicate')"
                             @click.stop="duplicateRecipe()" prepend-icon="$copy" :disabled="duplicateLoading">
                    {{ $t('Duplicate') }}
                    <template #append>
                        <v-progress-circular v-if="duplicateLoading" indeterminate size="small"></v-progress-circular>
                    </template>
                </v-list-item>
                <v-list-item v-if="isVisible('print')"
                             :to="{ name: 'RecipeViewPage', params: { id: recipe.id}, query: {print: 'true', servings: props.servings} }" :active="false" target="_blank" prepend-icon="fa-solid fa-print">
                    {{ $t('Print') }}
                </v-list-item>
                <v-divider v-if="isVisible('delete')"></v-divider>
                <v-list-item v-if="isVisible('delete')"
                             prepend-icon="$delete" class="text-error" @click="confirmDeleteRecipe()">
                    {{ $t('Delete') }}
                </v-list-item>
                <v-divider />
                <v-list-item prepend-icon="fa-solid fa-gear" @click="recipeSettingsOpen = true">
                    {{ $t('DisplaySettings') }}
                </v-list-item>
            </v-list>
        </v-menu>
    </v-btn>

    <model-edit-dialog model="MealPlan" :itemDefaults="{recipe: recipe, servings: recipe.servings}" :close-after-create="false" :close-after-save="false"
                       v-model="mealPlanDialog"></model-edit-dialog>

    <add-to-shopping-dialog v-if="isVisible('shopping')" :recipe="props.recipe" v-model="shoppingDialog"></add-to-shopping-dialog>
    <recipe-share-dialog v-if="isVisible('share')" :recipe="props.recipe" v-model="shareDialog"></recipe-share-dialog>
    <edit-recipe-books-dialog v-if="editBooksDialog" :recipe="props.recipe" v-model="editBooksDialog"></edit-recipe-books-dialog>
    <log-cooking-dialog v-if="logCookingDialog" :recipe="props.recipe" v-model="logCookingDialog"></log-cooking-dialog>
    <use-up-dialog v-if="props.context === 'view'" ref="useUpDialog"></use-up-dialog>
    <action-confirm-dialog ref="confirmDialog"></action-confirm-dialog>

    <dialog-shell v-model="photoEditorDialog" v-if="isVisible('photo') && (props.context === 'card' || props.context === 'view')" max-width="800" :title="$t('Edit_Photo')">
        <recipe-image-editor v-if="photoEditorDialog" :recipe-id="props.recipe.id!" v-model:images="photoEditorImages" />
    </dialog-shell>

</template>

<script setup lang="ts">
import {deletesOnlyItself} from "@/utils/delete_summary";
import {computed, nextTick, PropType, ref, watch} from 'vue'
import {Recipe, RecipeFlat, RecipeOverview, RecipeSimple} from "@/openapi";
import {api} from "@/api/client";
import {useApiRequest} from "@/composables/useApiRequest";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import RecipeShareDialog from "@/components/dialogs/RecipeShareDialog.vue";
import AddToShoppingDialog from "@/components/dialogs/AddToShoppingDialog.vue";
import EditRecipeBooksDialog from "@/components/dialogs/EditRecipeBooksDialog.vue";
import LogCookingDialog from "@/components/dialogs/LogCookingDialog.vue";
import UseUpDialog from "@/components/dialogs/UseUpDialog.vue";
import {recipeFoodIds} from "@/utils/pantry_utils";
import ActionConfirmDialog from "@/components/dialogs/ActionConfirmDialog.vue";
import {useDeleteConfirm} from "@/composables/useDeleteConfirm";
import RecipeImageEditor from "@/components/inputs/RecipeImageEditor.vue";
import DialogShell from '@/components/dialogs/DialogShell.vue'
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore.ts";
import {useRouter, useRoute} from "vue-router";
import {useI18n} from "vue-i18n";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import {useRecipeViewSettings} from '@/composables/useRecipeViewSettings'

const router = useRouter()
const route = useRoute()
const {t} = useI18n()
const {isOpen: recipeSettingsOpen} = useRecipeViewSettings()
const deviceSettings = useUserPreferenceStore().deviceSettings

const isOnRecipeView = computed(() => route.name === 'RecipeViewPage')

const props = defineProps({
    recipe: {type: Object as PropType<Recipe | RecipeOverview>, required: true},
    servings: {type: Number, default: undefined},
    size: {type: String, default: 'medium'},
    context: {type: String as PropType<'card' | 'view' | 'bar'>, default: 'card'},
})

const emit = defineEmits<{
    deleted: [id: number]
    'update:recipe': [recipe: Recipe | RecipeOverview]
    preview: []
}>()

const mealPlanDialog = ref(false)
const shoppingDialog = ref(false)
const shareDialog = ref(false)
const editBooksDialog = ref(false)
const logCookingDialog = ref(false)
const {confirmDialog, askDelete} = useDeleteConfirm()
const photoEditorDialog = ref(false)
const photoEditorImages = ref<any[]>([])
const duplicateLoading = ref(false)
const exportLoading = ref(false)
const useUpDialog = ref<InstanceType<typeof UseUpDialog> | null>(null)

function isVisible(key: string): boolean {
    // card_visibleMenuItems is a card-only decluttering preference. The recipe view is the
    // canonical menu and always shows its full applicable set, so trimming cards can never
    // hide (or strand) an action on the recipe page. Card-only items (cooklog/photo) keep
    // their own context guard in the template. (D13)
    if (props.context === 'view' || props.context === 'bar') return true
    return deviceSettings.card_visibleMenuItems.includes(key)
}

/** Open Use up scoped to this recipe's on-hand ingredients (FR-I5); the dialog intersects the
 *  recipe's food ids with the pantry, so passing all recipe food ids is safe. */
function openUseUp() {
    useUpDialog.value?.open({
        foodIds: recipeFoodIds(props.recipe as Recipe),
        title: t('UseUpRecipe', {recipe: props.recipe.name}),
    })
}

function openPhotoEditor() {
    return photoRead.run(props.recipe.id!)
}

// nothing here draws a failure, so a recipe that is gone is reported too. Without its photos the editor stays shut
const photoRead = useApiRequest((_signal, id: number) => api().apiRecipeRetrieve({id}), {keep: 'clear', report404: true})
watch(() => photoRead.data, read => {
    if (!read) return
    photoEditorImages.value = read.images ?? []
    photoEditorDialog.value = true
}, {flush: 'sync'})

// Refresh recipe image when photo editor closes. Look the recipe up by
// id rather than name — name is not unique and apiRecipeList could easily
// return a different recipe. Emit update:recipe instead of mutating the
// prop so the parent owns the state (one-way data flow). What is read is laid over
// the recipe the menu was given: a list's recipe has fields the full one lacks
// (makenow, _new), and the card's badges come from them.
watch(photoEditorDialog, (open) => {
    if (!open && props.recipe.id) {
        const given = props.recipe
        api().apiRecipeRetrieve({id: given.id!}).then(updated => {
            emit('update:recipe', {...given, ...updated})
        }).catch(() => {})
    }
})

/**
 * create a duplicate of the recipe by pulling its current data and creating a new recipe with the same data
 */
function duplicateRecipe() {
    duplicateLoading.value = true
    api().apiRecipeRetrieve({id: props.recipe.id!}).then(originalRecipe => {

        let recipe = {...originalRecipe, name: originalRecipe.name + `(${t('Copy')})`}
        delete recipe.id
        recipe.steps = recipe.steps.map((step) => {
            const s = {
                ...step,
                ingredients: step.ingredients.map((ingredient) => {
                    const ing = {...ingredient}
                    delete ing.id
                    return ing
                }),
            }
            delete s.id
            return s
        })

        if (recipe.properties != null) {
            recipe.properties = recipe.properties.map((p) => {
                const prop = {...p}
                delete prop.id
                return prop
            })
        }

        api().apiRecipeCreate({recipe: recipe}).then(newRecipe => {
            // TODO: copy RecipeImage records server-side during recipe duplication
            router.push({name: 'RecipeViewPage', params: {id: newRecipe.id!}})
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
            duplicateLoading.value = false
        })
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        duplicateLoading.value = false
    })
}

function exportRecipe() {
    exportLoading.value = true
    api().apiExportCreate({
        exportRequest: {
            type: 'DEFAULT',
            all: false,
            // RecipeSimple.url is server-computed/required, but the export endpoint only needs
            // id/name to look up the recipe - matches ExportDataSettings.vue's identical payload.
            recipes: [{id: props.recipe.id!, name: props.recipe.name}] as unknown as RecipeSimple[],
            customFilter: null,
        }
    }).then(() => {
        useMessageStore().addPreparedMessage(PreparedMessage.CREATE_SUCCESS)
        router.push({name: 'ExportDataSettings'})
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    }).finally(() => {
        exportLoading.value = false
    })
}

async function confirmDeleteRecipe() {
    // meal plans, books and the like go with a recipe: then it is deleted from the delete page, which lists them
    if (!await deletesOnlyItself('Recipe', props.recipe.id!)) {
        router.push({name: 'ModelDeletePage', params: {model: 'Recipe', id: props.recipe.id!}})
        return
    }
    if (await askDelete(t('Recipe'), props.recipe.name)) deleteRecipe()
}

function deleteRecipe() {
    api().apiRecipeDestroy({id: props.recipe.id!}).then(() => {
        useMessageStore().addPreparedMessage(PreparedMessage.DELETE_SUCCESS)
        if (isOnRecipeView.value) {
            router.push({name: 'SearchPage'})
        } else {
            emit('deleted', props.recipe.id!)
        }
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
    })
}

// The recipe-view hero image renders its own persistent edit icon (not this menu's "Edit Photo"
// item, which stays for accessibility/redundancy) - it triggers this dialog via a template ref
// since the dialog state lives here, not on the image.
defineExpose({openPhotoEditor})

</script>


<style scoped>

</style>
