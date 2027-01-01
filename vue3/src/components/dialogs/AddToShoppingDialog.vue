<template>
    <dialog-shell v-model="dialog" max-width="600px" :title="$t('Add_Servings_to_Shopping', {servings: servings})" :dirty="dirty">
        <recipe-shopping-preview ref="preview" external-commit :recipe="props.recipe" :meal-plan="props.mealPlan"
                                  :on-before-commit="props.onBeforeCommit" v-model:servings="servings" v-model:dirty="dirty"
                                  @created="dialog = false; emit('created')"></recipe-shopping-preview>
        <template #actions>
            <v-btn color="success" variant="tonal" prepend-icon="$shopping" data-test="add-to-shopping" :loading="preview?.loading" :disabled="preview?.failed" @click="preview?.createShoppingListRecipe()">
                {{ $t('Add_to_Shopping') }}
            </v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">

import {PropType, ref, useTemplateRef} from "vue";
import DialogShell from "@/components/dialogs/DialogShell.vue";
import {MealPlan, Recipe, RecipeFlat, RecipeOverview} from "@/openapi";
import RecipeShoppingPreview from "@/components/display/RecipeShoppingPreview.vue";

const emit = defineEmits(['created'])

const props = defineProps({
    recipe: {type: Object as PropType<Recipe | RecipeFlat | RecipeOverview>, required: true},
    mealPlan: {type: Object as PropType<MealPlan>, required: false},
    // Called on commit when mealPlan has no id yet - lets the opener persist an unsaved plan
    // (staging/reviewing ingredients never needed one) right before entries link to it.
    onBeforeCommit: {type: Function as PropType<() => Promise<MealPlan | undefined>>, required: false},
})

// v-model controlled by the opener (e.g. RecipeContextMenu's "Add to Shopping" item). Previously a
// private ref + activator="parent", which the menu could not drive — clicking it was a no-op (D10).
const dialog = defineModel<boolean>({default: false})
const preview = useTemplateRef<InstanceType<typeof RecipeShoppingPreview>>('preview')
const servings = ref(1)
const dirty = ref(false)

</script>

<style scoped>

</style>
