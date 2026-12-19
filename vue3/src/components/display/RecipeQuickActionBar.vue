<template>
    <scroll-reveal-bar :target="target" class="d-print-none">
        <div class="px-1 pt-1" data-test="recipe-quick-actions">
            <div class="d-flex align-center">
                <recipe-context-menu context="bar" :recipe="recipe" :servings="servings" @update:recipe="emit('update:recipe', $event as Recipe)"></recipe-context-menu>
            </div>
            <!-- which recipe this is, quietly: the bar is for acting, and tapping the name goes back to the top -->
            <button type="button" data-test="quick-title" class="d-block w-100 border-0 bg-transparent text-start text-truncate text-body-small text-medium-emphasis px-3 pb-1" @click="toTop">
                {{ recipe.name }}
            </button>
        </div>
    </scroll-reveal-bar>
</template>

<script setup lang="ts">
/**
 * The recipe view's bar for a phone: once the recipe's name row (with its menu) has scrolled away, the actions used while cooking come back as
 * labelled buttons, with the recipe's name under them as a quiet caption (tapping it goes back to the top). It is a ScrollRevealBar: it is added
 * when the name row has scrolled out of view, starts hidden, and then follows the scroll like the other bars.
 */
import ScrollRevealBar from '@/components/common/ScrollRevealBar.vue'
import RecipeContextMenu from '@/components/inputs/RecipeContextMenu.vue'
import type {Recipe} from '@/openapi'

defineProps<{
    /** the recipe's name row: the bar is there once it has scrolled out of view */
    target: HTMLElement | null
    recipe: Recipe
    servings?: number
}>()

const emit = defineEmits<{
    'update:recipe': [recipe: Recipe]
}>()

function toTop() {
    window.scrollTo({top: 0, behavior: 'smooth'})
}
</script>
