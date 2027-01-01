<template>
    <page-header :title="$t('Property_Editor')"></page-header>
    <v-container>
        <v-card :loading="recipeLoading || propertyTypesLoading">
            <v-card-text>
                <request-state v-if="typesRead.state === 'error'" :request="typesRead" inline></request-state>
                <request-state v-if="recipeRead.state === 'error' && !recipeCleared" :request="recipeRead" inline></request-state>
                <model-select model="Recipe" v-model="recipe" @update:model-value="recipeSelected()">
                    <template #append>
                        <v-btn :aria-label="$t('Open')" :title="$t('Open')" icon="fa-solid fa-arrow-up-right-from-square" :to="{name : 'RecipeViewPage', params: {id: recipe.id }}" v-if="recipe != undefined"></v-btn>
                    </template>
                </model-select>
            </v-card-text>
        </v-card>
        <v-row>
            <v-col>
                <v-table class="mt-2">
                    <thead>
                    <tr>
                        <th>{{ $t('Food') }}</th>
                        <th>
                            <v-btn variant="outlined" block href="https://fdc.nal.usda.gov/food-search" target="_blank" prepend-icon="$search" stacked>{{ $t('FDC_ID') }}</v-btn>
                        </th>
                        <th>
                            <v-btn variant="outlined" @click="dialog = true" block stacked>{{ $t('Amount') }}</v-btn>
                        </th>
                        <th>
                            <v-btn variant="outlined" @click="dialog = true" block stacked>{{ $t('Properties_Food_Unit') }}</v-btn>
                        </th>
                        <th v-for="pt in propertyTypes" :key="pt.id!">
                            <v-btn stacked block variant="outlined" class="mt-2 mb-2">
                                <span>{{ pt.name }}</span>
                                <span>
                        <v-chip color="info" size="x-small"><v-icon icon="fa-solid fa-arrow-down-1-9"></v-icon>{{ pt.order }}</v-chip>
                        <v-chip color="success" size="x-small" v-if="pt.fdcId"><v-icon icon="fa-solid fa-check"></v-icon>FDC</v-chip>
                        <v-chip color="error" size="x-small" v-if="!pt.fdcId"><v-icon icon="fa-solid fa-times"></v-icon>FDC</v-chip>
                        </span>
                                <model-edit-dialog model="PropertyType" :item="pt"></model-edit-dialog>
                            </v-btn>
                        </th>
                        <th>
                            <v-btn color="success" class="mt-1 float-right">
                                <v-icon icon="$create"></v-icon>
                                <model-edit-dialog model="PropertyType" @create="(pt:PropertyType) => addPropertyType(pt)"></model-edit-dialog>
                            </v-btn>
                        </th>
                    </tr>
                    </thead>
                    <tbody>
                    <tr v-for="[i, ingredient] in ingredients.entries()">
                        <td>
                            {{ ingredient.food.name }}
                            <!-- TODO weird mixture of using ingredients but not in the correct relation to the recipe not good, properly sort out and add easy unitconversion/food edit features -->
                            <!--                            <v-btn variant="outlined" block>-->
                            <!--                                {{ ingredient.food.name }}-->
                            <!--                                <model-edit-dialog model="Food" :item="ingredient.food!" @save="args => ingredient.food = args"></model-edit-dialog>-->
                            <!--                            </v-btn>-->
                            <!--                            <v-chip v-if="ingredient.unit && ingredient.food.propertiesFoodUnit && ingredient.unit.id == ingredient.food.propertiesFoodUnit.id" color="success"-->
                            <!--                                    size="small">{{ ingredient.unit.name }}-->
                            <!--                            </v-chip>-->
                            <!--                            <v-chip v-if="ingredient.unit && ingredient.food.propertiesFoodUnit && ingredient.unit.id != ingredient.food.propertiesFoodUnit.id" color="error"-->
                            <!--                                    size="small" class="cursor-pointer" prepend-icon="$create">-->
                            <!--                                {{ $t('Conversion') }}: {{ ingredient.unit.name }} <i class="fa-solid fa-arrow-right me-1 ms-1"></i>-->
                            <!--                                {{ ingredient.food.propertiesFoodUnit.name }}-->
                            <!--                                <model-edit-dialog model="UnitConversion"-->
                            <!--                                                   :item-defaults="{baseAmount: 1, baseUnit: ingredient.unit,  convertedUnit:  ingredient.food.propertiesFoodUnit, food: ingredient.food}"></model-edit-dialog>-->
                            <!--                            </v-chip>-->
                            <!--                            <v-chip v-if="ingredient.unit && !ingredient.food.propertiesFoodUnit" size="small">{{ ingredient.unit.name }}</v-chip>-->
                        </td>
                        <td>
                            <v-text-field type="number" v-model="ingredient.food.fdcId" density="compact" hide-details @change="updateFood(ingredient)" style="min-width: 180px"
                                          :loading="ingredient.loading">
                                <template #append-inner>
                                    <v-btn :aria-label="$t('Search')" :title="$t('Search')" icon="$search" size="small" density="compact" variant="plain" v-if="ingredient.food.fdcId == undefined"
                                           @click="fdcSelectedIngredient = ingredient; fdcDialog = true"></v-btn>
                                    <v-btn :aria-label="$t('Refresh')" :title="$t('Refresh')" @click="updateFoodFdcData(ingredient)" icon="fa-solid fa-arrows-rotate" size="small" density="compact" variant="plain"
                                           v-if="ingredient.food.fdcId"></v-btn>
                                    <v-btn :aria-label="$t('Open')" :title="$t('Open')" @click="openFdcPage(ingredient.food.fdcId)" :href="fdcFoodUrl(ingredient.food.fdcId)"
                                           target="_blank"
                                           icon="fa-solid fa-arrow-up-right-from-square"
                                           size="small" variant="plain" v-if="ingredient.food.fdcId"></v-btn>
                                </template>
                            </v-text-field>
                        </td>
                        <td>
                            <v-number-input v-model="ingredient.food.propertiesFoodAmount" density="compact" hide-details @change="updateFood(ingredient)"
                                            :loading="ingredient.loading" style="min-width: 100px" control-variant="hidden" :precision="2">

                            </v-number-input>
                        </td>
                        <td>
                            <model-select model="Unit" density="compact" v-model="ingredient.food.propertiesFoodUnit" hide-details @update:model-value="updateFood(ingredient)"></model-select>
                        </td>
                        <td v-for="p in ingredient.food.properties" v-bind:key="`${ingredient.food.id}_${p.propertyType.id}`">
                            <v-number-input v-model="p.propertyAmount" density="compact" hide-details v-if="p.propertyAmount != null" @change="updateFood(ingredient)"
                                            :precision="2"
                                            :loading="ingredient.loading" @click:clear="deleteFoodProperty(p, ingredient)" style="min-width: 120px" control-variant="hidden"
                                            clearable>

                            </v-number-input>

                            <v-btn variant="outlined" color="success" block v-if="p.propertyAmount == null" @click="p.propertyAmount = 0; updateFood(ingredient)">
                                <v-icon icon="$create"></v-icon>
                            </v-btn>
                        </td>
                        <td>

                        </td>
                    </tr>
                    </tbody>
                    <!-- TODO remove once append to body for model select is working properly -->
                    <v-spacer style="margin-top: 120px;"></v-spacer>
                </v-table>

                <v-card prepend-icon="fa-solid fa-calculator" :title="$t('Calculator')">
                    <v-card-text>
                        <v-row density="compact">
                            <v-col cols="12" md="3">
                                <v-text-field type="number" v-model="calculatorFromNumerator">
                                    <template #append>
                                        <i class="fa-solid fa-divide"></i>
                                    </template>
                                </v-text-field>
                            </v-col>
                            <v-col cols="12" md="3">
                                <v-text-field type="number" v-model="calculatorFromDenominator">
                                    <template #append>
                                        <i class="fa-solid fa-equals"></i>
                                    </template>
                                </v-text-field>
                            </v-col>
                            <v-col cols="12" md="3">
                                <v-text-field type="number" v-model="calculatorToNumerator">
                                    <template #append>
                                        <i class="fa-solid fa-divide"></i>
                                    </template>
                                    <template #append-inner>
                                        <btn-copy variant="plain" :copy-value="calculatorToNumerator"></btn-copy>
                                    </template>
                                </v-text-field>
                            </v-col>
                            <v-col cols="12" md="3">
                                <v-text-field type="number" v-model="calculatorToDenominator"></v-text-field>
                            </v-col>
                        </v-row>


                    </v-card-text>
                </v-card>

            </v-col>
        </v-row>

        <fdc-search-dialog v-model="fdcDialog"
                           @selected="(fdcId:number) => {fdcSelectedIngredient!.food.fdcId = fdcId; updateFoodFdcData(fdcSelectedIngredient!)}"></fdc-search-dialog>
    </v-container>

    <dialog-shell v-model="dialog" max-width="600" :title="$t('Update')">
        <p>{{ $t('Update_Existing_Data') }}</p>

        <model-select model="Unit" :label="$t('Properties_Food_Unit')" v-model="dialogUnit">
            <template v-slot:append>
                <v-btn :aria-label="$t('Save')" :title="$t('Save')" @click="changeAllUnits(dialogUnit!)" icon="$save" color="success" :disabled="dialogUnit == undefined"></v-btn>
            </template>
        </model-select>

        <v-text-field type="number" :label="$t('Properties_Food_Amount')" v-model="dialogAmount">
            <template v-slot:append>
                <v-btn :aria-label="$t('Save')" :title="$t('Save')" @click="changeAllPropertyFoodAmounts(dialogAmount)" icon="$save" color="success"></v-btn>
            </template>
        </v-text-field>
    </dialog-shell>

</template>

<script setup lang="ts">
import PageHeader from '@/components/common/PageHeader.vue'

import {computed, onMounted, ref, watch} from "vue";
import RequestState from "@/components/common/RequestState.vue";
import {useApiRequest} from "@/composables/useApiRequest";
import {Food, Ingredient, Property, PropertyType, Recipe, Unit} from "@/openapi";
import {api} from "@/api/client";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore";
import ModelEditDialog from "@/components/dialogs/ModelEditDialog.vue";
import DialogShell from '@/components/dialogs/DialogShell.vue'
import {useUrlSearchParams} from "@vueuse/core";
import BtnCopy from "@/components/buttons/BtnCopy.vue";
import FdcSearchDialog from "@/components/dialogs/FdcSearchDialog.vue";
import {fdcFoodUrl, openFdcPage} from "@/utils/fdc.ts";

// buildIngredientMap() only ever inserts ingredients that passed an `ingredient.food` truthy
// check, so every entry actually in `ingredients` has a non-null food — narrow the type to match.
type IngredientLoading = Ingredient & { loading?: boolean, food: Food }

const params = useUrlSearchParams('history', {})

// empty while there is nothing to show, e.g. when the amount divided by is 0 or not typed yet
const calculatorToNumerator = computed(() => {
    const result = calculatorFromNumerator.value / calculatorFromDenominator.value * calculatorToDenominator.value
    return Number.isFinite(result) ? result.toFixed(2) : ''
})

const dialog = ref(false)
const dialogAmount = ref(100)
const dialogUnit = ref<undefined | Unit>(undefined)

const calculatorFromNumerator = ref(250)
const calculatorFromDenominator = ref(500)
const calculatorToDenominator = ref(100)

const fdcDialog = ref(false)
const fdcSelectedIngredient = ref<IngredientLoading | undefined>(undefined)

const recipe = ref<undefined | Recipe>()
const propertyTypes = ref([] as PropertyType[])
const ingredients = ref(new Map<number, IngredientLoading>())

const recipeCleared = ref(false)
const recipeRead = useApiRequest((_signal, id: number) => api().apiRecipeRetrieve({id}), {keep: 'clear'})
const typesRead = useApiRequest(() => api().apiPropertyTypeList(), {keep: 'clear'})
const recipeLoading = computed(() => recipeRead.state === 'loading')
const propertyTypesLoading = computed(() => typesRead.state === 'loading')

// the foods are only laid out once the types are there: laying them out over no types would drop the values they have
let propertyTypesLoaded = false

watch(() => recipeRead.data, read => {
    if (!read) return
    recipe.value = read
    buildIngredientMap()
}, {flush: 'sync'})

watch(() => typesRead.data, read => {
    if (!read) return
    propertyTypes.value = read.results
    propertyTypesLoaded = true
    buildIngredientMap()
}, {flush: 'sync'})

onMounted(() => {
    loadPropertyTypes()

    if (params.recipe && typeof params.recipe == "string" && !isNaN(parseInt(params.recipe))) {
        loadRecipe(parseInt(params.recipe))
    }
})

/**
 * select or query param only load limited recipe data
 * function to retrieve recipe with all data
 * if successful trigger building of food map
 * @param id recipe id
 */
function loadRecipe(id: number) {
    // the foods of the recipe before are not those of the one now picked
    recipeCleared.value = false
    recipeRead.data = undefined
    ingredients.value = new Map<number, IngredientLoading>()
    recipeRead.run(id)
}

/** the picker's choice: load the recipe that was picked, or empty the table when it was cleared */
function recipeSelected() {
    if (recipe.value) {
        loadRecipe(recipe.value.id!)
    } else {
        recipeRead.abort()
        // a failure of the recipe that was picked says nothing about an empty picker
        recipeCleared.value = true
        buildIngredientMap()
    }
}

/** a newly created property type also gets its cell on every food */
function addPropertyType(propertyType: PropertyType) {
    // a list that could not be read is not complete with the new one added to it
    if (typesRead.state === 'error') return loadPropertyTypes()
    propertyTypes.value.push(propertyType)
    buildIngredientMap()
}

/**
 * load property types from server, if successful trigger building of food map
 */
function loadPropertyTypes() {
    typesRead.run()
}

/**
 * build map structure with foods and properties
 * add properties if a food is missing any
 * set null to indicate missing property, 0 for properties with the actual value 0
 */
function buildIngredientMap() {
    ingredients.value = new Map<number, IngredientLoading>()

    if (recipe.value && propertyTypesLoaded) {
        // the picker's choice has no steps until the full recipe has been loaded
        recipe.value.steps?.forEach(step => {
            step.ingredients.forEach(ingredient => {
                if (ingredient.food && !ingredients.value.has(ingredient.food.id!)) {
                    let i: IngredientLoading = buildIngredientFoodProperties(ingredient as IngredientLoading)
                    i.loading = false
                    ingredients.value.set(i.food.id!, i)
                }
            })
        })
    }
}

/**
 * add all property types to food in the correct order
 * add null if no data exists for a property type to indicate a missing property
 * @param ingredient
 */
function buildIngredientFoodProperties(ingredient: IngredientLoading): IngredientLoading {
    let existingProperties = new Map<number, Property>()
    ingredient.food.properties!.forEach(fp => {
        existingProperties.set(fp.propertyType.id!, fp)
    })

    ingredient.food.properties = [] as Property[]

    propertyTypes.value.forEach(pt => {
        if (existingProperties.has(pt.id!)) {
            ingredient.food.properties!.push(existingProperties.get(pt.id!)!)
        } else {
            ingredient.food.properties!.push({propertyType: pt, propertyAmount: null} as Property)
        }
    })

    return ingredient
}

/**
 * deletes the given property either on client or also on server if it has an id
 * @param p
 * @param ingredient
 */
function deleteFoodProperty(p: Property, ingredient: IngredientLoading) {
    if (p.id) {
        ingredient.loading = true
        api().apiPropertyDestroy({id: p.id}).then(r => {
            p.propertyAmount = null
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
        }).finally(() => {
            ingredient.loading = false
        })
    } else {
        p.propertyAmount = null
    }
}

/**
 * update food
 * @param ingredient
 */
function updateFood(ingredient: IngredientLoading) {
    ingredient.loading = true
    api().apiFoodPartialUpdate({id: ingredient.food.id!, patchedFood: ingredient.food}).then(r => {

    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    }).finally(() => {
        ingredient.loading = false
    })
}

/**
 * Update the food FDC data on the server and put the updated food into the food map
 * @param ingredient
 */
function updateFoodFdcData(ingredient: IngredientLoading) {
    if (ingredient.food.fdcId) {
        ingredient.loading = true
        api().apiFoodFdcCreate({id: ingredient.food.id!, food: ingredient.food}).then(r => {
            ingredient.food = r
            ingredients.value.set(r.id!, buildIngredientFoodProperties(ingredient))
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        }).finally(() => {
            ingredient.loading = false
        })
    }
}

/**
 * update all foods with the given unit
 * @param unit
 */
function changeAllUnits(unit: Unit) {
    ingredients.value.forEach(ingredient => {
        ingredient.food.propertiesFoodUnit = unit
        updateFood(ingredient)
    })
}

/**
 * update all foods with the given amount
 * @param amount
 */
function changeAllPropertyFoodAmounts(amount: number) {
    ingredients.value.forEach(ingredient => {
        ingredient.food.propertiesFoodAmount = amount
        updateFood(ingredient)
    })
}


</script>

<style scoped>

</style>