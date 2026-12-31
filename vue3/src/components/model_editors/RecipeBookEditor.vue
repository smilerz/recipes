<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">

        <template #toolbar>
            <tab-strip v-model="tab" :loading="loading">
                <v-tab value="book">{{ $t('Book') }}</v-tab>
                <v-tab value="recipes" :disabled="!isUpdate()">{{ $t('Recipes') }}</v-tab>
            </tab-strip>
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
import {ref} from "vue";
import {ApiApi, Recipe, RecipeBook, RecipeBookEntry, SharedUser} from "@/openapi";
import {VDataTableUpdateOptions} from "@/vuetify";

import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import TabStrip from "@/components/common/TabStrip.vue";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import UserFileField from "@/components/inputs/UserFileField.vue";
import ClosableHelpAlert from "@/components/display/ClosableHelpAlert.vue";
import {ErrorMessageType, MessageType, useMessageStore} from "@/stores/MessageStore";
import {useI18n} from "vue-i18n";

const props = defineProps(modelEditorProps<RecipeBook>())

const emit = defineEmits(modelEditorEmits)
const {initialize, isUpdate, loading, editingObj, editorBase} = useModelEditorFunctions<RecipeBook>('RecipeBook', emit)

const {t} = useI18n()
const tab = ref("book")
const recipeBookEntries = ref([] as RecipeBookEntry[])

const selectedRecipe = ref({} as Recipe)

const tablePage = ref(1)
const itemCount = ref(0)
// goes up when a page is asked for and again when it arrives, to tell whether the one on screen has been replaced
let pagesRead = 0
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
            editingObj.value.shared = [] as SharedUser[]
            recipeBookEntries.value = []
        },
        existingItemFunction: () => {
            recipeBookEntries.value = []
        },
        itemDefaults: props.itemDefaults
    })

/**
 * add selected recipe into the book and client list, unless it is in the book already
 */
async function addRecipeToBook() {
    const recipe = selectedRecipe.value?.id
    if (recipe == undefined) return

    const api = new ApiApi()
    const book = editingObj.value.id!

    let duplicateFound = recipeBookEntries.value.some(rBE => rBE.recipe == recipe)
    // the table holds one page: ask the server about the rest of the book
    if (!duplicateFound && itemCount.value > recipeBookEntries.value.length) {
        try {
            duplicateFound = (await api.apiRecipeBookEntryList({book, recipe, pageSize: 1, makenowBadge: false})).count > 0
        } catch (err) {
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
            return
        }
    }

    if (duplicateFound) {
        selectedRecipe.value = {} as Recipe
        useMessageStore().addMessage(MessageType.WARNING, t('WarningRecipeBookEntryDuplicate'), 5000)
        return
    }

    api.apiRecipeBookEntryCreate({recipeBookEntry: {book, recipe}}).then(r => {
        // the server answers a second add of the same recipe with the entry it already made
        if (!recipeBookEntries.value.some(rBE => rBE.id == r.id)) {
            recipeBookEntries.value.push(r)
            itemCount.value++
        }
        selectedRecipe.value = {} as Recipe
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    })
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

    api.apiRecipeBookEntryDestroy({id: recipeBookEntry.id!}).then((r) => {
        // looked up now: another remove or a page change may have moved the rows since the click
        const index = recipeBookEntries.value.findIndex(rBE => rBE.id! == recipeBookEntry.id!)
        if (index >= 0) recipeBookEntries.value.splice(index, 1)
        itemCount.value--
        // a page read after this point is no longer the one the entry was taken from
        const read = index >= 0 ? pagesRead : -1
        // the page is empty but the book is not: show what the server has there now, or on the new last page
        if (recipeBookEntries.value.length == 0 && itemCount.value > 0) {
            const lastPage = Math.ceil(itemCount.value / pageSize.value)
            loadRecipeBookEntries({page: Math.min(tablePage.value, lastPage), itemsPerPage: pageSize.value})
        }
        useMessageStore().addMessage(MessageType.SUCCESS, {title: t('Removed'), text: ''}, 6000, {}, {
            label: t('Undo'),
            callback: () => restoreRecipeToBook(book, recipe, read, index),
        })
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
    })
}

/**
 * undo a removeRecipeFromBook by recreating the entry and putting it back at its original position
 */
function restoreRecipeToBook(book: number, recipe: number, read: number, index: number) {
    let api = new ApiApi()

    api.apiRecipeBookEntryCreate({recipeBookEntry: {book, recipe}}).then(r => {
        if (pagesRead == read) {
            recipeBookEntries.value.splice(Math.min(index, recipeBookEntries.value.length), 0, r)
            itemCount.value++
        } else {
            loadRecipeBookEntries({page: tablePage.value, itemsPerPage: pageSize.value})
        }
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

    pagesRead++
    api.apiRecipeBookEntryList({page: options.page, pageSize: options.itemsPerPage ?? pageSize.value, book: editingObj.value.id, makenowBadge: false}).then((r: any) => {
        pagesRead++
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