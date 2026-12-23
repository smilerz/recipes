<template>
    <model-editor-base
        :loading="loading"
        :dialog="dialog"
        @save="onSave()"
        @delete="useMealPlanStore().plans.delete(editingObj.id!); deleteObject()"
        @close="emit('close'); editingObjChanged = false"
        :is-update="isUpdate()"
        :is-changed="editingObjChanged || shoppingChoices"
        :model-class="modelClass"
        :object-name="editingObjName()"
        :editing-object="editingObj">

        <template #toolbar>
            <tab-strip v-model="tab" :loading="loading">
                <v-tab prepend-icon="$mealplan" value="plan" class="meal-plan-tab">{{ $t('Meal_Plan') }}</v-tab>
                <v-tab prepend-icon="$shopping" value="shopping" v-if="editingObj.shopping || editingObj.addshopping || shoppingTabAvailable" class="meal-plan-tab">{{ $t('Shopping_list') }}</v-tab>
            </tab-strip>
        </template>

        <template #body>
            <v-card-text>
                <v-tabs-window v-model="tab">
                    <v-tabs-window-item value="plan">
                        <v-form :disabled="loading">

                            <v-row>
                                <v-col cols="12" md="6">
                                    <ModelSelect model="Recipe" :label="$t('Recipe')" v-model="editingObj.recipe"
                                                 @update:modelValue="editingObj.servings = editingObj.recipe ? editingObj.recipe.servings : 1"></ModelSelect>
                                    <!--                                <v-number-input label="Days" control-variant="split" :min="1"></v-number-input>-->
                                    <!--TODO create days input with +/- synced to date -->
                                    <recipe-card :recipe="editingObj.recipe" :servings="editingObj.servings" v-if="editingObj && editingObj.recipe" link-target="_blank"></recipe-card>

                                    <v-checkbox :label="$t('AddToShopping')" :model-value="editingObj.addshopping" @update:model-value="onAddShoppingToggle" hide-details
                                                data-test="addshopping-checkbox" v-if="editingObj.recipe && !editingObj.shopping"></v-checkbox>

                                    <meal-plan-prep-section v-if="editingObj.recipe && editingObj.fromDate" ref="prepSection" class="mt-3"
                                                            :recipe="editingObj.recipe" :servings="editingObj.servings" :from-date="editingObj.fromDate" :meal-type="editingObj.mealType"
                                                            :dish-name="editingObj.recipe.name"></meal-plan-prep-section>
                                </v-col>
                                <v-col cols="12" md="6">
                                    <v-text-field :label="$t('Title')" v-model="editingObj.title"></v-text-field>
                                    <v-row no-gutters class="datetime-joined-group">
                                        <v-col cols="12" sm="7">
                                            <date-input
                                                v-model="dateRangeValue"
                                                @update:modelValue="updateDate()"
                                                :first-day-of-week="resolveStartingDay(useUserPreferenceStore().deviceSettings.mealplan_startingDayOfWeek)"
                                                :show-week="useUserPreferenceStore().deviceSettings.mealplan_displayWeekNumbers"
                                                :label="$t('Date')"
                                                multiple="range"
                                                prepend-icon=""
                                                prepend-inner-icon="$calendar"
                                                hide-details
                                            ></date-input>
                                        </v-col>
                                        <v-col cols="12" sm="5">
                                            <v-text-field v-model="mealPlanTime"
                                                :active="timePickerMenu" :focus="timePickerMenu"
                                                :label="$t('Time')" prepend-inner-icon="fa-solid fa-clock" readonly
                                                hide-details>
                                                <v-menu v-model="timePickerMenu" :close-on-content-click="false"
                                                        activator="parent" transition="scale-transition">
                                                    <v-time-picker v-if="timePickerMenu" format="24hr"
                                                                   v-model="mealPlanTime"
                                                                   @update:modelValue="applyTimeToEditingDates"></v-time-picker>
                                                </v-menu>
                                            </v-text-field>
                                        </v-col>
                                    </v-row>

                                    <v-input>
                                        <v-btn-group elevation="1" class="w-100" divided border>
                                            <v-btn class="w-25" @click="adjustDateRangeLength(dateRangeValue,-1); updateDate()"><i class="fa-solid fa-minus"></i></v-btn>
                                            <v-btn class="w-25" @click="dateRangeValue = shiftDateRange(dateRangeValue, -1); updateDate()"><i class="fa-solid fa-angles-left"></i>
                                            </v-btn>
                                            <v-btn class="w-25" @click="dateRangeValue = shiftDateRange(dateRangeValue, +1); updateDate()"><i class="fa-solid fa-angles-right"></i>
                                            </v-btn>
                                            <v-btn class="w-25" @click="adjustDateRangeLength(dateRangeValue,+1); updateDate()"><i class="$create"></i></v-btn>
                                        </v-btn-group>
                                    </v-input>

                                    <ModelSelect model="MealType" :label="$t('Meal_Type')" :allow-create="true" v-model="editingObj.mealType"></ModelSelect>
                                    <scalable-number-input v-model="editingObj.servings" :label="$t('Servings')"></scalable-number-input>
                                </v-col>

                            </v-row>
                            <v-row density="compact">
                                <v-col cols="12">
                                    <v-textarea :label="$t('Note')" v-model="editingObj.note" rows="3"></v-textarea>
                                </v-col>
                            </v-row>

                        </v-form>
                    </v-tabs-window-item>

                    <v-tabs-window-item value="shopping">
                        <!-- Same reusable component either way - staging (not yet committed) shows the
                             recipe's ingredients with a commit button; live (already committed) shows the
                             real, editable ShoppingListEntry rows once they're loaded. -->
                        <recipe-shopping-preview v-if="editingObj.recipe && editingObj.shopping && shoppingEntries !== undefined"
                                                  :key="editingObj.id"
                                                  :recipe="editingObj.recipe" :meal-plan="editingObj" v-model:servings="editingObj.servings"
                                                  :existing-entries="shoppingEntries"></recipe-shopping-preview>
                        <recipe-shopping-preview v-else-if="editingObj.recipe && !editingObj.shopping"
                                                  :recipe="editingObj.recipe" :meal-plan="editingObj" v-model:servings="editingObj.servings"
                                                  :on-before-commit="ensurePlanSaved" :preloaded="prepSection?.loaded" :made-recipe-ids="prepSection?.madeRecipeIds ?? []"
                                                  :locked-recipe-ids="prepSection?.plannedRecipeIds ?? []" :prep-servings="prepSection?.pendingServings ?? {}"
                                                  :prep-entry-for="prepEntryFor" @make="onMake"
                                                  v-model:dirty="shoppingChoices"
                                                  @created="onShoppingCreated"></recipe-shopping-preview>
                        <state-block v-else state="loading" inline></state-block>

                    </v-tabs-window-item>
                </v-tabs-window>
            </v-card-text>
        </template>
    </model-editor-base>

</template>

<script setup lang="ts">
import {resolveStartingDay} from '@/utils/mealplan_agenda'
import StateBlock from "@/components/common/StateBlock.vue";

import {nextTick, onMounted, PropType, ref, toRaw, watch} from "vue";
import {ApiApi, MealPlan, MealType, ShoppingListRecipe} from "@/openapi";
import ModelEditorBase from "@/components/model_editors/ModelEditorBase.vue";
import TabStrip from "@/components/common/TabStrip.vue";
import {useModelEditorFunctions} from "@/composables/useModelEditorFunctions";
import {DateTime} from "luxon";
import {adjustDateRangeLength, shiftDateRange} from "@/utils/date_utils";
import ModelSelect from "@/components/inputs/ModelSelect.vue";
import RecipeCard from "@/components/display/RecipeCard.vue";
import DateInput from '@/components/inputs/DateInput.vue'
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import {ErrorMessageType, MessageType, useMessageStore} from "@/stores/MessageStore";
import {fetchAllPages} from "@/utils/paging_utils";
import ShoppingLineItem from "@/components/display/ShoppingLineItem.vue";
import ShoppingListEntryInput from "@/components/inputs/ShoppingListEntryInput.vue";
import ScalableNumberInput from "@/components/inputs/ScalableNumberInput.vue";
import {useMealPlanStore} from "@/stores/MealPlanStore";
import RecipeShoppingPreview from "@/components/display/RecipeShoppingPreview.vue";
import MealPlanPrepSection from "@/components/display/MealPlanPrepSection.vue";
import {resolveMealplanShoppingAction} from "@/utils/mealplan_shopping";
import type {ShoppingListEntry} from "@/openapi";

const props = defineProps({
    item: {type: {} as PropType<MealPlan>, required: false, default: null},
    itemDefaults: {type: {} as PropType<MealPlan>, required: false, default: {} as MealPlan},
    itemId: {type: [Number, String], required: false, default: undefined},
    dialog: {type: Boolean, default: false}
})

const emit = defineEmits(['create', 'save', 'delete', 'close', 'changedState'])
const {
    setupState,
    deleteObject,
    saveObject,
    isUpdate,
    editingObjName,
    applyItemDefaults,
    loading,
    editingObj,
    editingObjChanged,
    modelClass
} = useModelEditorFunctions<MealPlan>('MealPlan', emit)

/**
 * watch prop changes and re-initialize editor
 * required to embed editor directly into pages and be able to change item from the outside
 */
watch([() => props.item, () => props.itemId], () => {
    initializeEditor()
})

// object specific data (for selects/display)
const tab = ref('plan')

// `addshopping` is a write-only backend field - never echoed back in a save response - so
// editingObj.addshopping reverts to undefined right after Save even when the user's intent to
// review/add shopping items is still current. This tracks that intent independently so the
// Shopping tab stays reachable once Save resolves it (see onSave()'s openPreview branch).
const shoppingTabAvailable = ref(false)

// the sub-recipes section: its Make / add-servings choices are applied once the dish is saved
const prepSection = ref<InstanceType<typeof MealPlanPrepSection> | null>(null)

// the prep entries made so far, by the sub-recipe's id: the Shopping tab puts what is ticked under a sub-recipe on its entry's own list
const preparedEntries = new Map<number, MealPlan>()

function prepEntryFor(recipeId: number): MealPlan | undefined {
    return preparedEntries.get(recipeId)
}

/** the Shopping tab's Make answer is the Prep section's answer: one decision, set in either place */
function onMake(recipeId: number, make: boolean) {
    prepSection.value?.setMake(recipeId, make)
}

/** make the Prep section's choices real and show the entries it touched on the plan */
async function applyPrepChoices(prep: InstanceType<typeof MealPlanPrepSection> | null) {
    for (const entry of await prep?.commit() ?? []) {
        if (!entry.id) continue
        useMealPlanStore().plans.set(entry.id, entry)
        if (entry.recipe?.id != undefined) preparedEntries.set(entry.recipe.id, entry)
    }
}

function onSave() {
    const wantsShopping = !isUpdate() && !!editingObj.value.recipe && !!editingObj.value.addshopping
    const action = resolveMealplanShoppingAction(wantsShopping)
    // the server never adds the lines on create: the preview commits the entries the user chose
    editingObj.value.addshopping = action.addshopping
    // held now: saving may close the dialog, and the prep choices still have to be made real afterwards
    const prep = prepSection.value
    return saveObject().then(async (obj: MealPlan | undefined) => {
        if (!obj?.id) return obj  // save failed (e.g. validation error) — saveObject already surfaced it
        useMealPlanStore().plans.set(obj.id, obj)
        await applyPrepChoices(prep)
        if (action.openPreview && obj.recipe) {
            shoppingTabAvailable.value = true
        }
        return obj
    })
}

const dateRangeValue = ref([] as Date[])
const timePickerMenu = ref(false)
const mealPlanTime = ref('12:00')

watch(() => editingObj.value.mealType, (newType, oldType) => {
    if (newType?.time && newType?.time !== oldType?.time) {
        mealPlanTime.value = newType.time.substring(0, 5)
        applyTimeToEditingDates()
    }
})

// Checking the box just reveals the Shopping tab (which already shows the same staging preview
// inline, item 17) as reachable - it does not navigate there itself, the user clicks it when
// ready.
watch(() => editingObj.value.addshopping, (val) => {
    if (!val || editingObj.value.shopping) return
    shoppingTabAvailable.value = true
})

/**
 * MealPlanSerializer.update() ignores addshopping (only create() reads it), so on an existing plan
 * the checkbox only reveals the Shopping tab - it is not an unsaved edit. Same restore-after-flush
 * pattern as onShoppingCreated(): the deep change watcher runs on the next flush, so the previous
 * state is put back after it.
 */
function onAddShoppingToggle(val: boolean | null) {
    const changed = editingObjChanged.value
    editingObj.value.addshopping = !!val
    if (!isUpdate()) return
    nextTick(() => {
        editingObjChanged.value = changed
    })
}

/**
 * ensures the plan is persisted before the shopping preview commits its entries - a shopping
 * entry links to a real meal-plan id, but staging/reviewing it never required one. Called by
 * RecipeShoppingPreview only when its own "Add to Shopping" button is clicked.
 */
async function ensurePlanSaved(): Promise<MealPlan | undefined> {
    if (isUpdate()) {
        // the dish is already saved, but the prep entries that the Shopping tab is about to put lists on may not exist yet
        await applyPrepChoices(prepSection.value)
        return editingObj.value
    }
    // the caller (the shopping preview) is about to commit its own entries right after this -
    // the backend's create() serializer ALSO silently auto-adds when addshopping is true
    // (RecipeShoppingEditor, server-side), which would otherwise produce a second, duplicate
    // ShoppingListRecipe for the same plan+recipe.
    editingObj.value.addshopping = false
    const prep = prepSection.value
    const obj = await saveObject()
    if (obj?.id) {
        useMealPlanStore().plans.set(obj.id, obj)
        // this save does not go through Save, and the Make choices would otherwise be lost if the dialog is closed after the commit
        await applyPrepChoices(prep)
    }
    return obj
}

function applyTimeToEditingDates() {
    if (!mealPlanTime.value) return
    let changed = editingObjChanged.value
    const [hours, minutes] = mealPlanTime.value.split(':').map(Number)
    if (editingObj.value.fromDate) {
        editingObj.value.fromDate = DateTime.fromJSDate(editingObj.value.fromDate)
            .set({hour: hours, minute: minutes, second: 0, millisecond: 0}).toJSDate()
    }
    if (editingObj.value.toDate) {
        editingObj.value.toDate = DateTime.fromJSDate(editingObj.value.toDate)
            .set({hour: hours, minute: minutes, second: 0, millisecond: 0}).toJSDate()
    }
    nextTick(() => {
        editingObjChanged.value = changed
    })
}

const shoppingEntries = ref<ShoppingListEntry[] | undefined>(undefined)

/**
 * fetch just this plan's shopping entries (not the whole household list) so
 * recipe-shopping-preview can render its live, editable view.
 */
async function loadShoppingEntries() {
    if (!editingObj.value.id) return
    try {
        const api = new ApiApi()
        const mealplan = editingObj.value.id
        shoppingEntries.value = await fetchAllPages((page, pageSize) => api.apiShoppingListEntryList({mealplan, page, pageSize}))
    } catch (err) {
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    }
}

/**
 * load the plan's entries once switching to an already-committed Shopping tab - never triggers
 * a save (the tab is only reachable once the plan is saved or the preview is staging, per its
 * own v-if/v-else-if).
 */
watch(() => tab.value, (newVal) => {
    if (newVal !== 'shopping' || !editingObj.value.shopping) return
    loadShoppingEntries()
})

// ticks in the shopping list that have not been added yet: not part of the plan, but lost on closing all the same, so the editor asks
// first and its dialog does not close on a tap outside
const shoppingChoices = ref(false)
watch(() => [editingObjChanged.value, shoppingChoices.value], ([planChanged, choices]) => emit('changedState', !!(planChanged || choices)))

/**
 * the shopping preview already persisted the entries itself (independent of Save) - don't let
 * this nested mutation mark the whole plan as unsaved. editingObjChanged's watcher runs on the
 * next tick's flush, so it must be reset after that flush, not synchronously here.
 */
function onShoppingCreated() {
    const changed = editingObjChanged.value
    shoppingChoices.value = false
    // shopping is server-computed (readonly) on the generated type, but this is a deliberate
    // local-cache sync after the preview dialog persisted the shopping list itself.
    ;(editingObj.value as any).shopping = true
    // the calendar reads the plan from the store, which still holds the pre-shopping copy
    const mealPlanStore = useMealPlanStore()
    const storedPlan = editingObj.value.id !== undefined ? mealPlanStore.plans.get(editingObj.value.id) : undefined
    if (storedPlan) mealPlanStore.plans.set(storedPlan.id!, {...storedPlan, shopping: true})
    loadShoppingEntries()
    nextTick(() => {
        editingObjChanged.value = changed
    })
}

onMounted(() => {
    initializeEditor()
})

/**
 * component specific state setup logic
 */
function initializeEditor() {
    const api = new ApiApi()

    // load meal types and create new object based on default type when initially loading
    // TODO remove this once moved to user preference from MealType property
    loading.value = true

    setupState(props.item, props.itemId, {
        newItemFunction: () => {
            const noonToday = DateTime.now().set({hour: 12, minute: 0, second: 0, millisecond: 0})
            editingObj.value.fromDate = noonToday.toJSDate()
            editingObj.value.toDate = noonToday.toJSDate()
            mealPlanTime.value = '12:00'

            editingObj.value.servings = 1

            const defaultMealType = useUserPreferenceStore().userSettings.defaultMealType
            if (defaultMealType){
                editingObj.value.mealType = defaultMealType
            }

            editingObj.value.addshopping = useUserPreferenceStore().userSettings.mealplanAutoaddShopping

            applyItemDefaults(props.itemDefaults)

            if (editingObj.value.mealType?.time) {
                mealPlanTime.value = editingObj.value.mealType.time.substring(0, 5)
            }
            applyTimeToEditingDates()

            if (editingObj.value.toDate < editingObj.value.fromDate) {
                editingObj.value.toDate = editingObj.value.fromDate
            }

            initializeDateRange()

            nextTick(() => {
                editingObjChanged.value = false
            })
        }, existingItemFunction: () => {
            editingObj.value = structuredClone(toRaw(editingObj.value))
            if (editingObj.value.fromDate) {
                mealPlanTime.value = DateTime.fromJSDate(editingObj.value.fromDate).toFormat('HH:mm')
            }
            initializeDateRange()
        }
    },)

}

/**
 * update the editing object with data from the date range selector whenever its changed (could probably be a watcher)
 */
// TODO properly hook into beforeSave hook if i ever implement one for model editors
function updateDate() {
    // v-date-input emits an empty array (not null) when cleared - `!= null` alone let an
    // empty array through, corrupting fromDate to undefined and crashing Save (#21).
    if (dateRangeValue.value != null && dateRangeValue.value.length > 0) {
        editingObj.value.fromDate = dateRangeValue.value[0]
        if (dateRangeValue.value[dateRangeValue.value.length - 1] > editingObj.value.fromDate) {
            editingObj.value.toDate = dateRangeValue.value[dateRangeValue.value.length - 1]
        } else {
            editingObj.value.toDate = editingObj.value.fromDate
        }
        applyTimeToEditingDates()
    } else {
        useMessageStore().addMessage(MessageType.WARNING, 'Missing Date', 7000)
    }
}

/**
 * initialize the dateRange selector when the editingObject is initialized
 */
function initializeDateRange() {
    if (editingObj.value.toDate && DateTime.fromJSDate(editingObj.value.toDate).diff(DateTime.fromJSDate(editingObj.value.fromDate), 'days').toObject().days! >= 1) {
        dateRangeValue.value = [editingObj.value.fromDate]
        let currentDate = DateTime.fromJSDate(editingObj.value.fromDate).plus({day: 1}).toJSDate()
        while (currentDate <= editingObj.value.toDate) {
            dateRangeValue.value.push(currentDate)
            currentDate = DateTime.fromJSDate(currentDate).plus({day: 1}).toJSDate()
        }
    } else {
        dateRangeValue.value = [editingObj.value.fromDate, editingObj.value.fromDate]
    }
}

</script>

<style scoped>
/* pinned to a fixed half-width instead of v-tabs' "grow" (equal-share of visible tabs) so the
   Meal Plan tab doesn't jump between full and half width as the Shopping List tab appears/disappears */
.meal-plan-tab {
    flex: 0 0 50%;
    max-width: 50%;
}

@media (min-width: 600px) {
    .datetime-joined-group {
        background: rgba(var(--v-theme-on-surface), 0.04);
        border-radius: 4px 4px 0 0;
    }
    .datetime-joined-group :deep(.v-field__overlay) {
        display: none;
    }
    .datetime-joined-group :deep(.v-field) {
        border-radius: 0;
    }
    .datetime-joined-group > :first-child :deep(.v-field) {
        border-top-left-radius: 4px;
    }
    .datetime-joined-group > :last-child :deep(.v-field) {
        border-top-right-radius: 4px;
    }
}
</style>