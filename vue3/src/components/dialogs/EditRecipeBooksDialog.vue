<template>
    <dialog-shell ref="shell" v-model="dialog" max-width="400px" :title="$t('Edit_Books')" :loading="loading">
        <model-select model="RecipeBook" v-model="selectedBook">
            <template #append>
                <v-btn icon color="success" data-testid="add-book" :aria-label="$t('Add')" :disabled="!selectedBook || loading" @click="addToBook()">
                    <v-icon icon="$create"></v-icon>
                </v-btn>
            </template>
        </model-select>
        <request-state v-if="booksRead.state === 'error'" :request="booksRead" inline></request-state>
        <v-list v-if="entries.length > 0">
            <v-list-item v-for="entry in entries" :key="entry.id" prepend-icon="$books">
                <span data-testid="book-name">{{ entry.bookContent?.name }}</span>
                <template #append>
                    <v-btn icon="$delete" variant="text" color="error" data-testid="remove-book" :aria-label="$t('Delete')" :title="$t('Delete')" @click="removeFromBook(entry)"></v-btn>
                </template>
            </v-list-item>
        </v-list>
    </dialog-shell>
</template>

<script setup lang="ts">
import {PropType, ref, computed, watch} from "vue";
import {useI18n} from "vue-i18n";
import {RecipeBook, RecipeBookEntry, Recipe, RecipeOverview} from "@/openapi";
import {api} from "@/api/client";
import {ErrorMessageType, MessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";
import {fetchAllPages} from "@/utils/paging_utils";
import DialogShell from "@/components/dialogs/DialogShell.vue";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import RequestState from "@/components/common/RequestState.vue";
import {useApiRequest} from "@/composables/useApiRequest";

const props = defineProps({
    recipe: {type: Object as PropType<Recipe | RecipeOverview>, required: true},
    modelValue: {type: Boolean, default: false},
})

const emit = defineEmits(['update:modelValue'])

const {t} = useI18n()

const dialog = computed({
    get: () => props.modelValue,
    set: (val: boolean) => emit('update:modelValue', val),
})

const selectedBook = ref<RecipeBook | null>(null)
const entries = ref([] as RecipeBookEntry[])
const adding = ref(false)

const booksRead = useApiRequest((_signal, recipe: number) =>
    fetchAllPages((page, pageSize) => api().apiRecipeBookEntryList({recipe, page, pageSize, makenowBadge: false})), {keep: 'clear'})
const loading = computed(() => adding.value || booksRead.state === 'loading')
watch(() => booksRead.data, rows => {
    if (rows) entries.value = rows
}, {flush: 'sync'})

const removing = new Set<number>()

watch(() => [props.modelValue, props.recipe.id], ([open]) => {
    entries.value = []
    // a closed dialog, or another recipe, wants no answer of the read before
    booksRead.abort()
    booksRead.data = undefined
    if (open) loadEntries()
}, {immediate: true})

/**
 * load the books the recipe is in
 */
function loadEntries() {
    booksRead.run(props.recipe.id!)
}

/**
 * add the recipe to the selected book, unless it is in it already
 */
const shell = ref<InstanceType<typeof DialogShell> | null>(null)

function addToBook() {
    if (!selectedBook.value) return
    const book = selectedBook.value.id!
    if (entries.value.some(e => e.book == book)) {
        useMessageStore().addMessage(MessageType.WARNING, t('WarningRecipeBookEntryDuplicate'), 5000)
        return
    }
    adding.value = true
    api().apiRecipeBookEntryCreate({recipeBookEntry: {book, recipe: props.recipe.id!}}).then(r => {
        // the list that could not be read is not complete with this one added to it
        if (booksRead.state === 'error') loadEntries()
        else entries.value.push(r)
        selectedBook.value = null
        shell.value?.markClean() // the picked book is added, nothing is left to lose
        useMessageStore().addPreparedMessage(PreparedMessage.CREATE_SUCCESS)
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    }).finally(() => {
        adding.value = false
    })
}

/**
 * take the recipe out of the book of the given entry, with a chance to undo it
 */
function removeFromBook(entry: RecipeBookEntry) {
    if (removing.has(entry.id!)) return
    removing.add(entry.id!)
    const book = entry.book
    const recipe = props.recipe.id!

    api().apiRecipeBookEntryDestroy({id: entry.id!}).then(() => {
        const index = entries.value.findIndex(e => e.id == entry.id)
        if (index >= 0) entries.value.splice(index, 1)
        useMessageStore().addMessage(MessageType.SUCCESS, {title: t('Removed'), text: ''}, 6000, {}, {
            label: t('Undo'),
            callback: () => restoreToBook(book, recipe, index),
        })
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
    }).finally(() => {
        removing.delete(entry.id!)
    })
}

/**
 * undo removeFromBook by recreating the entry at its old position
 */
function restoreToBook(book: number, recipe: number, index: number) {
    api().apiRecipeBookEntryCreate({recipeBookEntry: {book, recipe}}).then(r => {
        if (recipe !== props.recipe.id) return
        entries.value.splice(Math.min(index, entries.value.length), 0, r)
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    })
}
</script>
