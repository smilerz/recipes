<template>
    <v-form>
        <settings-section-header :title="$t('Search')"></settings-section-header>

        <v-alert variant="tonal" color="warning" :text="$t('SearchSettingsWarning')"></v-alert>

        <p class="mt-2 mb-2"> {{ $t('SearchSettingsOverview') }}</p>
        <v-card :title="$t('FuzzySearchPreset') +' (' + $t('Default') + ')'" :subtitle="$t('FuzzySearchHelp')">
            <template #append>
                <v-btn color="success" @click="applyFuzzyPreset()">{{ $t('Apply') }}</v-btn>
            </template>
        </v-card>
        <v-card :title="$t('Precision')" :subtitle="$t('PrecisionSearchHelp')" class="mt-2">
            <template #append>
                <v-btn color="success" @click="applyPrecisePreset()">{{ $t('Apply') }}</v-btn>
            </template>
        </v-card>

        <p class="text-title-large mt-4">{{ $t('Advanced Search Settings') }}</p>
        <v-divider class="mb-3"></v-divider>

        <v-form v-if="searchPreferences">

            <v-select v-model="searchPreferences.search" :items="searchMethods" :label="$t('Method')"></v-select>

            <v-checkbox v-model="searchPreferences.lookup" :label="$t('EnableFuzzySearch')" persistent-hint :hint="$t('FuzzySearchListsHelp')" class="mb-2"></v-checkbox>
            <v-number-input v-model="searchPreferences.lookupThreshold" data-test="list-threshold" class="mb-4" :disabled="!searchPreferences.lookup" :precision="2" :min="0.01" :max="1" :step="0.1"
                            :label="$t('ListSearchThreshold')" persistent-hint :hint="$t('ListSearchThresholdHelp')"></v-number-input>
            <v-number-input v-model="searchPreferences.trigramThreshold" :precision="2" :min="0.01" :max="1" :step="0.1" :label="$t('TrigramThreshold')" persistent-hint
                            :hint="$t('TrigramThresholdHelp')"></v-number-input>

            <ModelSelect model="SearchFields" mode="tags" v-model="searchPreferences.unaccent" :label="$t('IgnoreAccents')" :hint="$t('IgnoreAccentsHelp')"></ModelSelect>
            <ModelSelect model="SearchFields" mode="tags" v-model="searchPreferences.icontains" :label="$t('PartialMatch')" :hint="$t('PartialMatchHelp')"></ModelSelect>
            <ModelSelect model="SearchFields" mode="tags" v-model="searchPreferences.istartswith" :label="$t('StartsWith')" :hint="$t('StartsWithHelp')"></ModelSelect>
            <ModelSelect model="SearchFields" mode="tags" v-model="searchPreferences.fulltext" :label="$t('Fulltext')" :hint="$t('FulltextHelp')"></ModelSelect>
            <ModelSelect model="SearchFields" mode="tags" v-model="searchPreferences.trigram" :label="$t('TrigramFields')" :hint="$t('TrigramFieldsHelp')"></ModelSelect>

            <settings-save-bar :dirty="searchChanged" :saving="loading" @save="updateSearchSettings()"></settings-save-bar>
        </v-form>
    </v-form>
</template>


<script setup lang="ts">
import SettingsSectionHeader from '@/components/settings/SettingsSectionHeader.vue'
import SettingsSaveBar from '@/components/settings/SettingsSaveBar.vue'

import {computed, onMounted, ref} from "vue";
import {useI18n} from "vue-i18n";
import {ApiApi, SearchFields, SearchPreference} from "@/openapi";
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";
import ModelSelect from "@/components/inputs/ModelSelect.vue";

const {t} = useI18n()

const searchMethods = computed(() => [
    {title: t('SearchMethodSimple'), value: 'plain'},
    {title: t('SearchMethodPhrase'), value: 'phrase'},
    {title: t('SearchMethodWeb'), value: 'websearch'},
    {title: t('SearchMethodRaw'), value: 'raw'},
])

const loading = ref(false)
const searchPreferences = ref<undefined | SearchPreference>(undefined)
// as the server last had them, to tell whether they were changed and not saved
const savedSearchPreferences = ref('')
const searchChanged = computed(() => savedSearchPreferences.value !== '' && JSON.stringify(searchPreferences.value) !== savedSearchPreferences.value)
const searchFields = ref<SearchFields[]>([])

onMounted(() => {
    loadSearchSettings()
    loadSearchFields()
})

/**
 * load search preferences from DB
 */
function loadSearchSettings() {
    let api = new ApiApi()
    loading.value = true
    api.apiSearchPreferenceList().then(r => {
        if (r.length == 1) {
            searchPreferences.value = r[0]
            savedSearchPreferences.value = JSON.stringify(r[0])
        }
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }).finally(() => {
        loading.value = false
    })

}

/**
 * update search preferences in DB
 */
function updateSearchSettings() {
    let api = new ApiApi()

    loading.value = true
    if (searchPreferences.value != undefined) {

        api.apiSearchPreferencePartialUpdate({patchedSearchPreference: searchPreferences.value, user: useUserPreferenceStore().userSettings.user.id!}).then(r => {
            searchPreferences.value = r
            savedSearchPreferences.value = JSON.stringify(r)
            useMessageStore().addPreparedMessage(PreparedMessage.UPDATE_SUCCESS)
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        }).finally(() => {
            loading.value = false
        })
    }
}

function loadSearchFields() {
    let api = new ApiApi()

    api.apiSearchFieldsList().then(r => {
        searchFields.value = r
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    })
}

/**
 * apply recommended values for a fuzzy behaving search
 */
function applyFuzzyPreset() {
    let nameSearchField = getSearchFieldByName('Name')

    if (searchPreferences.value && nameSearchField) {
        searchPreferences.value.search = 'plain'
        searchPreferences.value.unaccent = [nameSearchField]
        searchPreferences.value.icontains = [nameSearchField]
        searchPreferences.value.istartswith = []
        searchPreferences.value.fulltext = []
        searchPreferences.value.trigram = [nameSearchField]
        searchPreferences.value.trigramThreshold = 0.2
        searchPreferences.value.lookup = true
        searchPreferences.value.lookupThreshold = 0.2

        updateSearchSettings()
    }
}

/**
 * apply recommended values for a precise behaving search
 */
function applyPrecisePreset() {
    let nameSearchField = getSearchFieldByName('Name')
    let ingredientsSearchField = getSearchFieldByName('Ingredients')

    if (searchPreferences.value && nameSearchField && ingredientsSearchField) {
        searchPreferences.value.search = 'websearch'
        searchPreferences.value.unaccent = []
        searchPreferences.value.icontains = [nameSearchField]
        searchPreferences.value.istartswith = [nameSearchField]
        searchPreferences.value.fulltext = [ingredientsSearchField]
        searchPreferences.value.trigram = []
        searchPreferences.value.trigramThreshold = 0.2
        searchPreferences.value.lookup = true
        searchPreferences.value.lookupThreshold = 0.2

        updateSearchSettings()
    }
}

/**
 * small helper method to get a search field by its name
 * @param sfName name of the search field to find
 */
function getSearchFieldByName(sfName: string) {
    let searchField: undefined | SearchFields = undefined
    searchFields.value.forEach(sf => {
        if (sf.name == sfName) {
            searchField = sf
        }
    })
    return searchField
}

</script>

<style scoped>

</style>