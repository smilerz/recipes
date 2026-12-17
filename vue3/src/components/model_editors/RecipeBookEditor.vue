<template>
    <model-editor-base
        :loading="loading"
        :dialog="dialog"
        @save="saveObject"
        @delete="deleteObject"
        @close="emit('close'); editingObjChanged = false"
        :is-update="isUpdate()"
        :is-changed="editingObjChanged"
        :model-class="modelClass"
        :object-name="editingObjName()"
        :editing-object="editingObj">

        <template #toolbar>
            <editor-tabs v-model="tab" :loading="loading">
                <v-tab value="book">{{ $t('Book') }}</v-tab>
                <v-tab value="recipes" :disabled="!isUpdate()">{{ $t('Recipes') }}</v-tab>
            </editor-tabs>
        </template>

        <template #body>
            <v-card-text>
                <v-tabs-window v-model="tab">

                    <v-tabs-window-item value="book">
                        <closable-help-alert :title="$t('Book')" :text="$t('BookHelp')"></closable-help-alert>
                        <v-form :disabled="loading" class="mt-5">
                            <v-text-field :label="$t('Name')" v-model="editingObj.name"></v-text-field>
                            <v-textarea :label="$t('Description')" v-model="editingObj.description" rows="3"></v-textarea>
                            <user-file-field v-model="editingObj.image" :label="$t('Image')" />
                            <model-select model="User" :label="$t('Shared')" :hint="$t('SharedHelp')" v-model="editingObj.shared" mode="tags"></model-select>
                            <model-select model="CustomFilter" :label="$t('SavedSearch')" v-model="editingObj.filter"></model-select>
                            <v-number-input :label="$t('Order')" :hint="$t('OrderInformation')" v-model="editingObj.order"></v-number-input>
                        </v-form>
                    </v-tabs-window-item>

                    <v-tabs-window-item value="recipes">
                        <model-select model="Recipe" v-model="selectedRecipe">
                            <template #append>
                                <v-btn icon color="success" @click="addRecipeToBook()">
                                    <v-icon icon="$create"></v-icon>
                                </v-btn>
                            </template>
                        </model-select>
                        <v-data-table-server
                            @update:options="loadRecipeBookEntries"
                            :items="recipeBookEntries"
                            :headers="tableHeaders"
                            :items-length="itemCount"
                            :page="tablePage"
                            :items-per-page="pageSize"
                        >
                            <template #item.action="{item}">
                                <v-btn :aria-label="$t('Remove')" :title="$t('Remove')" icon="$delete" color="error" @click="removeRecipeFromBook(item)"></v-btn>
                            </template>

                            <!-- paged in place: the footer of the editor is Save -->
                            <template #bottom>
                                <pagination-bar :pinned="false" :page="tablePage" :items-length="itemCount" :items-per-page="pageSize" :page-size="pageSize"
                                                @update:page="loadRecipeBookEntries({page: $event, itemsPerPage: pageSize})"
                                                @update:page-size="onPageSize"></pagination-bar>
                            </template>
                        </v-data-table-server>
                    </v-tabs-window-item>
                </v-tabs-window>
            </v-card-text>
        </template>
    </model-editor-base>
</template>

<script setup lang="ts">

import {usePageSize} from "@/composables/usePageSize"
import PaginationBar from '@/components/common/PaginationBar.vue'
import {PropType, ref} from "vue";
import {ApiApi, Recipe, RecipeBook, RecipeBookEntry, User} from "@/openapi";
import {VDataTableUpdateOptions} from "@/vuetify";

import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import EditorTabs from "@/components/common/EditorTabs.vue";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import UserFileField from "@/components/inputs/UserFileField.vue";
import ClosableHelpAlert from "@/components/display/ClosableHelpAlert.vue";
import {ErrorMessageType, MessageType, useMessageStore} from "@/stores/MessageStore";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import {useI18n} from "vue-i18n";

const props = defineProps({
    item: {type: {} as PropType<RecipeBook>, required: false, default: null},
    itemId: {type: [Number, String], required: false, default: undefined},
    itemDefaults: {type: {} as PropType<RecipeBook>, required: false, default: {} as RecipeBook},
    dialog: {type: Boolean, default: false}
})

const emit = defineEmits(['create', 'save', 'delete', 'close', 'changedState'])
const {initialize, deleteObject, saveObject, isUpdate, editingObjName, loading, editingObj, editingObjChanged, modelClass} = useModelEditorFunctions<RecipeBook>('RecipeBook', emit)

const {t} = useI18n()
const tab = ref("book")
const recipeBookEntries = ref([] as RecipeBookEntry[])

const selectedRecipe = ref({} as Recipe)

const tablePage = ref(1)
const itemCount = ref(0)
const pageSize = usePageSize('RecipeBook')

function onPageSize(size: number) {
    pageSize.value = size
    loadRecipeBookEntries({page: 1, itemsPerPage: size})
}

const tableHeaders = [
    {title: t('Name'), key: 'recipeContent.name',},
    {key: 'action', width: '1%', noBreak: true, align: 'end' as const},
]

initialize(props, {
        newItemFunction: () => {
            editingObj.value.shared = [] as User[]
            recipeBookEntries.value = []
        },
        existingItemFunction: () => {
            recipeBookEntries.value = []
        },
        itemDefaults: props.itemDefaults
    })

/**
 * add selected recipe into the book and client list
 */
function addRecipeToBook() {
    let api = new ApiApi()

    if (Object.keys(selectedRecipe.value).length > 0) {
        let duplicateFound = false

        recipeBookEntries.value.forEach(rBE => {
            if (rBE.recipe == selectedRecipe.value.id) {
                duplicateFound = true
            }
        })

        if (!duplicateFound) {
            api.apiRecipeBookEntryCreate({recipeBookEntry: {book: editingObj.value.id!, recipe: selectedRecipe.value.id!}}).then(r => {
                recipeBookEntries.value.push(r)
                selectedRecipe.value = {} as Recipe
            }).catch(err => {
                useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
            })
        } else {
            selectedRecipe.value = {} as Recipe
            useMessageStore().addMessage(MessageType.WARNING, t('WarningRecipeBookEntryDuplicate'), 5000)
        }
    }
}

/**
 * remove the given entry from the book both in the database and on the frontend
 * @param recipeBookEntry
 */
function removeRecipeFromBook(recipeBookEntry: RecipeBookEntry) {
    let api = new ApiApi()

    // capture for undo before deleting
    const book = recipeBookEntry.book
    const recipe = recipeBookEntry.recipe
    const index = recipeBookEntries.value.findIndex(rBE => rBE.id! == recipeBookEntry.id!)

    api.apiRecipeBookEntryDestroy({id: recipeBookEntry.id!}).then((r) => {
        recipeBookEntries.value.splice(index, 1)
        useMessageStore().addMessage(MessageType.SUCCESS, {title: t('Removed'), text: ''}, 6000, {}, {
            label: t('Undo'),
            callback: () => restoreRecipeToBook(book, recipe, index),
        })
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
    })
}

/**
 * undo a removeRecipeFromBook by recreating the entry and putting it back at its original position
 */
function restoreRecipeToBook(book: number, recipe: number, index: number) {
    let api = new ApiApi()

    api.apiRecipeBookEntryCreate({recipeBookEntry: {book, recipe}}).then(r => {
        recipeBookEntries.value.splice(Math.min(index, recipeBookEntries.value.length), 0, r)
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    })
}

/**
 * load items from API whenever the table calls for it
 * parameters defined by vuetify
 * @param options
 */
function loadRecipeBookEntries(options: VDataTableUpdateOptions) {
    let api = new ApiApi()

    loading.value = true
    window.scrollTo({top: 0, behavior: 'smooth'})

    if (tablePage.value != options.page) {
        tablePage.value = options.page
    }

    api.apiRecipeBookEntryList({page: options.page, pageSize: options.itemsPerPage ?? pageSize.value, book: editingObj.value.id, makenowBadge: false}).then((r: any) => {
        recipeBookEntries.value = r.results
        itemCount.value = r.count
    }).catch((err: any) => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }).finally(() => {
        loading.value = false
    })
}

</script>

<style scoped>

</style>