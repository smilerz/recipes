<template>
    <v-card class="card cv-item pa-0" hover
            :style="{'top': itemTop, 'height': itemHeight, 'border-color': mealPlan.mealType.color ?? undefined}"
            :draggable="true"
            :key="value.id"
            @dragstart="emit('onDragStart', value, $event)"
            :class="value.classes">
        <v-card-text class="pa-0">
            <div class="d-flex flex-row align-items-center">
                <div class="flex-column" v-if="detailedItems">
                    <recipe-image :height="itemHeight" :width="itemHeight" :recipe="mealPlan.recipe ?? undefined"></recipe-image>
                </div>
                <div class="flex-column flex-grow-0 pa-1 title-wrap"
                     :class="titleWrapClass">
                    <span class="font-light" :class="{'two-line-text': detailedItems,'one-line-text': !detailedItems,}">
                        {{ itemTitle }}
                    </span>
                </div>
            </div>
            <!-- the card's bottom right: the warning, then the shopping cart, then the book that opens the recipe in a new tab (the card itself opens the entry) -->
            <div class="calendar-corner calendar-corner-right d-flex align-center">
                <prep-gap-warning v-if="prepGaps.length || missingFoods.length" :names="prepGaps" :missing="missingFoods" :missing-ids="missingFoodIds" :subs="prepGapSubs" :plan="mealPlan" class="calendar-gap" data-test="calendar-prep-gap"></prep-gap-warning>
                <i class="fas fa-shopping-cart text-medium-emphasis me-1" v-if="mealPlan.shopping" data-test="calendar-cart"/>
                <v-btn v-if="mealPlan.recipe" icon="$recipes" variant="text" size="x-small" density="comfortable" :href="recipeHref" target="_blank" rel="noopener"
                       :aria-label="$t('OpenRecipe', {name: itemTitle})" :title="$t('OpenRecipe', {name: itemTitle})" data-test="calendar-entry-recipe" @click.stop @mousedown.stop></v-btn>
            </div>
            <model-edit-dialog model="MealPlan" :item="mealPlan" @delete="(args: MealPlan) => emit('delete', args)"></model-edit-dialog>
        </v-card-text>
    </v-card>
</template>

<script setup lang="ts">

import {computed, PropType} from "vue";
import {IMealPlanNormalizedCalendarItem} from "@/types/MealPlan";
import RecipeImage from "@/components/display/RecipeImage.vue";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import {MealPlan} from "@/openapi";
import {useMealPlanStore} from "@/stores/MealPlanStore";
import PrepGapWarning from "@/components/display/PrepGapWarning.vue";
import {recipeLocation} from "@/utils/mealplan_agenda";
import {useRouter} from "vue-router";

const emit = defineEmits({
    onDragStart: (value: IMealPlanNormalizedCalendarItem, event: DragEvent) => {
        return true
    },
    delete: (value: MealPlan) => {
        return true
    }
})

let props = defineProps({
    value: {type: Object as PropType<IMealPlanNormalizedCalendarItem>, required: true},
    itemHeight: {type: String,},
    itemTop: {type: String,},
    detailedItems: {type: Boolean, default: true}
})

const mealPlan = computed(() => {
    return props.value.originalItem.mealPlan
})

// the sub-recipes of this dish that nobody has planned, by name
const prepGaps = computed(() => mealPlan.value.id != undefined ? useMealPlanStore().prepGaps.get(mealPlan.value.id) ?? [] : [])
// the foods this dish is missing, by name
const missingFoods = computed(() => mealPlan.value.id != undefined ? useMealPlanStore().missingFoods.get(mealPlan.value.id) ?? [] : [])
const prepGapSubs = computed(() => mealPlan.value.id != undefined ? useMealPlanStore().prepGapSubs.get(mealPlan.value.id) ?? [] : [])
const missingFoodIds = computed(() => mealPlan.value.id != undefined ? useMealPlanStore().missingFoodIds.get(mealPlan.value.id) ?? [] : [])

// a one-row card has no bottom row, so its title leaves room at the right for what sits in the corner: the book, the cart, the warning
const titleWrapClass = computed(() => {
    if (props.detailedItems || !mealPlan.value.recipe) return {}
    const corner = 1 + (mealPlan.value.shopping ? 1 : 0) + (prepGaps.value.length || missingFoods.value.length ? 1 : 0)
    return {'title-wrap-compact': corner === 1, 'title-wrap-compact-both': corner === 2, 'title-wrap-compact-all': corner === 3}
})

const router = useRouter()

// where the recipe is, scaled to the servings planned
const recipeHref = computed(() => mealPlan.value.recipe != undefined ? router.resolve(recipeLocation(mealPlan.value)).href : undefined)

// the title the user gave an entry wins, as it does when the entry has no recipe; the recipe's name is the fallback
const itemTitle = computed(() => {
    if (mealPlan.value.title != null && mealPlan.value.title !== "") {
        return mealPlan.value.title
    } else if (mealPlan.value.recipe != undefined) {
        return mealPlan.value.recipe.name
    } else {
        return 'ERROR'
    }
})


</script>

<style scoped>

/* the card's bottom right holds the cart and the book */
.calendar-corner {
    position: absolute;
    bottom: 2px;
    line-height: 1;
}

.calendar-corner-right {
    right: 2px;
}

/* a one-row card has no bottom row, so its title leaves room at the right for the book, and for the cart and the warning as well when there are some */
.title-wrap-compact {
    padding-right: 24px !important;
}

.title-wrap-compact-both {
    padding-right: 44px !important;
}

.title-wrap-compact-all {
    padding-right: 64px !important;
}

/* the warning's button is as tall as the text, so it does not stretch the card's one row */
.calendar-gap {
    height: 1.2em;
    width: 1.2em;
}

.title-wrap {
    min-width: 0;
}

.two-line-text {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
}

.one-line-text {
    display: -webkit-box;
    -webkit-line-clamp: 1;
    -webkit-box-orient: vertical;
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
}

.three-line-text {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
}
</style>
