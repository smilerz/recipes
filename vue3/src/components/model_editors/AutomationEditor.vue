<template>
    <model-editor-base v-bind="editorBase" :dialog="dialog">
        <v-text-field :label="$t('Name')" v-model="editingObj.name"></v-text-field>
        <v-select :label="$t('Type')" :items="AUTOMATION_TYPES" v-model="editingObj.type"
                  :hint="CAPPED_TYPES.includes(editingObj.type) ? $t('AutomationRuleLimitHelp') : undefined" persistent-hint></v-select>

        <v-text-field :label="$t('Parameter') + ' 1'" v-model="editingObj.param1"></v-text-field>
        <v-text-field :label="$t('Parameter') + ' 2'" v-model="editingObj.param2"></v-text-field>
        <v-text-field :label="$t('Parameter') + ' 3'" v-model="editingObj.param3"></v-text-field>

        <v-textarea :label="$t('Description')" v-model="editingObj.description"></v-textarea>
        <v-number-input :label="$t('Order')" :step="10" v-model="editingObj.order" :hint="$t('OrderInformation')" control-variant="stacked"></v-number-input>
        <v-checkbox :label="$t('Disabled')" v-model="editingObj.disabled"></v-checkbox>

        <a href="https://docs.tandoor.dev/features/automation/" target="_blank">{{ $t('Learn_More') }}</a>
    </model-editor-base>

</template>

<script setup lang="ts">


import {Automation} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {modelEditorEmits, modelEditorProps} from "@/composables/modelEditorProps";
import {useI18n} from "vue-i18n";

const {t} = useI18n()

const props = defineProps(modelEditorProps<Automation>())

const emit = defineEmits(modelEditorEmits)
const {initialize, editingObj, applyItemDefaults, editorBase} = useModelEditorFunctions<Automation>('Automation', emit)

// object specific data (for selects/display)

const AUTOMATION_TYPES = [
    {value: "FOOD_ALIAS", title: t("Food_Alias")},
    {value: "UNIT_ALIAS", title: t("Unit_Alias")},
    {value: "KEYWORD_ALIAS", title: t("Keyword_Alias")},
    {value: "NAME_REPLACE", title: t("Name_Replace")},
    {value: "DESCRIPTION_REPLACE", title: t("Description_Replace")},
    {value: "INSTRUCTION_REPLACE", title: t("Instruction_Replace")},
    {value: "FOOD_REPLACE", title: t("Food_Replace")},
    {value: "UNIT_REPLACE", title: t("Unit_Replace")},
    {value: "NEVER_UNIT", title: t("Never_Unit")},
    {value: "TRANSPOSE_WORDS", title: t("Transpose_Words")}
]

// the types of which the server allows only a limited number of enabled rules (CAPPED_TYPES in cookbook/helper/automation_helper.py)
const CAPPED_TYPES: string[] = ["TRANSPOSE_WORDS", "NAME_REPLACE", "DESCRIPTION_REPLACE", "INSTRUCTION_REPLACE", "FOOD_REPLACE", "UNIT_REPLACE"]

initialize(props, {
        newItemFunction: () => {
            editingObj.value.order = 0

            applyItemDefaults(props.itemDefaults)
        },
        itemDefaults: props.itemDefaults
    })

</script>

<style scoped>

</style>