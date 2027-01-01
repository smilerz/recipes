<template>
    <dialog-shell v-model="dialog" dismiss="close" :activator="props.activator" style="max-width: 75vw;" :title="$t('Export')">
        <v-row>
            <v-col>

                <v-btn-toggle border divided v-model="mode">
                    <v-btn value="md_list"><i class="fa-solid fa-list-check"></i></v-btn>
                    <v-btn value="md_table"><i class="fa-solid fa-table-cells"></i></v-btn>
                    <v-btn value="csv"><i class="fa-solid fa-file-csv"></i></v-btn>
                </v-btn-toggle>
            </v-col>
        </v-row>

        <v-row>
            <v-col>
                <v-text-field :label="$t('csv_delim_label')" :hint="$t('csv_delim_help')" persistent-hint
                              v-model="useUserPreferenceStore().userSettings.csvDelim"></v-text-field>

            </v-col>
            <v-col>
                <v-text-field :label="$t('csv_prefix_label')" :hint="$t('csv_prefix_help')" persistent-hint
                              v-model="useUserPreferenceStore().userSettings.csvPrefix"></v-text-field>
            </v-col>
        </v-row>
        <v-row>
            <v-col>
                <v-textarea :model-value="exportText" auto-grow max-rows="25" readonly>

                </v-textarea>
            </v-col>
        </v-row>
        <btn-copy class="float-right" :copy-value="exportText"></btn-copy>

        <template #actions>
            <v-btn @click="downloadExport()" prepend-icon="fa-solid fa-download">{{ $t('Download') }}</v-btn>
            <v-btn @click="copy(exportText)" prepend-icon="$copy">{{ $t('Copy') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import DialogShell from '@/components/dialogs/DialogShell.vue'
import {computed, PropType, ref, shallowRef} from "vue";
import {useShoppingStore} from "@/stores/ShoppingStore.ts";
import {isEntryVisible, isShoppingCategoryVisible, isShoppingListFoodVisible} from "@/utils/logic_utils.ts";
import {useI18n} from "vue-i18n";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore.ts";
import {ShoppingListEntry} from "@/openapi";
import BtnCopy from "@/components/buttons/BtnCopy.vue";
import {useClipboard} from "@vueuse/core";
import {EditorSupportedModels, getGenericModelFromString} from "@/types/Models.ts";

const {t} = useI18n()
// legacy: plain http, common for self-hosted servers, has no clipboard API
const {copy} = useClipboard({legacy: true})

const props = defineProps({
    activator: {default: 'parent'},
})

const dialog = defineModel<boolean>()
const mode = ref<'md_list' | 'md_table' | 'csv'>('md_list')

/**
 * shorthand for csvDelim user preference
 */
const csvDelim = computed(() => {
    return useUserPreferenceStore().userSettings.csvDelim
})

/**
 * compute the export text
 */
const exportText = computed(() => {
    let textArray: string[] = []

    textArray.push(formatHeader())

    useShoppingStore().entriesByGroup.forEach(category => {
        if (isShoppingCategoryVisible(category, useUserPreferenceStore().deviceSettings)) {
            if (category.name === useShoppingStore().UNDEFINED_CATEGORY) {
                textArray.push(formatCategory(t('NoCategory')))
            } else {
                textArray.push(formatCategory(category.name))
            }

            category.foods.forEach(food => {
                if (isShoppingListFoodVisible(food, useUserPreferenceStore().deviceSettings)) {
                    food.entries.forEach(entry => {
                        if (isEntryVisible(entry, useUserPreferenceStore().deviceSettings)) {
                            textArray.push(formatEntry(entry))
                        }
                    })
                }
            })
        }
    })

    // the md list has no header, and its first category line starts with a line break
    if (mode.value == 'md_list') {
        return textArray.slice(1).join('\n').replace(/^\n/, '')
    }

    return textArray.join('\n')
})

/**
 * create the header for the exported list depending on the mode
 */
function formatHeader() {
    if (mode.value == 'md_list') {
        return ''
    } else if (mode.value == 'md_table') {
        return `|${t('Amount')}|${t('Unit')}|${t('Food')}|\n|-|-|-|`
    } else if (mode.value == 'csv') {
        return `${t('Amount')} ${csvDelim.value} ${t('Unit')} ${csvDelim.value} ${t('Food')}`
    }
    return ''
}

/** a field that would break the row apart (it holds the delimiter, a quote or a line break) is quoted, its quotes doubled */
function csvField(value: string) {
    const delimiter = csvDelim.value
    if (!/["\r\n]/.test(value) && !(delimiter && value.includes(delimiter))) return value
    return `"${value.replace(/"/g, '""')}"`
}

/**
 * format category lines depending on the mode
 * @param categoryName name of the category
 */
function formatCategory(categoryName: string) {
    if (mode.value == 'md_list') {
        return `\n${categoryName}`
    } else if (mode.value == 'md_table') {
        return `|${categoryName}|`
    } else if (mode.value == 'csv') {
        return `${csvField(categoryName)}${csvDelim.value}${csvDelim.value}`
    }
    return ''
}

/**
 * format the shopping list entry according to the selected mode
 * @param entry
 */
function formatEntry(entry: ShoppingListEntry) {
    if (mode.value == 'md_list') {
        // an entry without a unit (or a list without a prefix) leaves no gap behind
        return [useUserPreferenceStore().userSettings.csvPrefix, entry.amount, entry.unit?.name, entry.food?.name].filter(part => part != null && part !== '').join(' ')
    } else if (mode.value == 'md_table') {
        return `|${entry.amount}|${(entry.unit) ? entry.unit.name : ''}|${entry.food?.name}|`
    } else if (mode.value == 'csv') {
        return [entry.amount, entry.unit?.name ?? '', entry.food?.name].map(field => csvField(String(field))).join(csvDelim.value)
    }
    return ''
}

/**
 * encode the exportText into a URI and trigger browser to download the export as a file
 */
function downloadExport() {
    // encodeURIComponent: a # left as it is would end the file there
    let data = "data:text/text;charset=utf-8," + encodeURIComponent(exportText.value)
    let link = document.createElement("a")
    link.setAttribute("href", data)

    if (mode.value == 'md_list' || mode.value == 'md_table') {
        link.setAttribute("download", `${t('Shopping_list')}.md`)
    } else if (mode.value == 'csv') {
        link.setAttribute("download", `${t('Shopping_list')}.csv`)
    }
    link.click()
}

</script>

<style scoped>

</style>