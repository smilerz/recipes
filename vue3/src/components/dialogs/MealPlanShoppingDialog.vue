<template>
    <dialog-shell v-model="dialog" max-width="700px" :title="$t('MealPlanShoppingTitle')" icon="$shopping" :loading="loading || adding">
        <date-input :label="$t('Date')"
                    multiple="range"
                    v-model="range"
                    :first-day-of-week="resolveStartingDay(useUserPreferenceStore().deviceSettings.mealplan_startingDayOfWeek)"
                    :show-week="useUserPreferenceStore().deviceSettings.mealplan_displayWeekNumbers"
                    prepend-icon=""
                    prepend-inner-icon="$calendar"
                    hide-details
                    class="mb-3"
        ></date-input>
        <model-select model="ShoppingList" mode="tags" :label="$t('Shopping_list')" :hint="$t('LeaveEmptyForDefaultList')" v-model="lists"></model-select>

        <!-- a list that could not be read says so: it is not known that nothing is planned -->
        <request-state v-if="planRead.state === 'error' && range?.length" :request="planRead" inline></request-state>

        <v-alert v-else-if="!loading && entries.length === 0" type="info" variant="tonal" density="compact" class="mt-3" data-test="no-entries">
            {{ $t('MealPlanShoppingNothing') }}
        </v-alert>

        <template v-else>
        <v-btn-toggle v-model="view" mandatory divided border density="comfortable" class="mt-3">
            <v-btn value="merged" data-test="view-food">{{ $t('MealPlanShoppingByFood') }}</v-btn>
            <v-btn value="recipes" data-test="view-recipes">{{ $t('MealPlanShoppingByRecipe') }}</v-btn>
            <v-btn value="prep" data-test="view-prep" :disabled="!prepLines.length">{{ $t('PrepSection') }}</v-btn>
        </v-btn-toggle>

        <!-- one line per food and unit across the entries; a tick here is a tick on every row behind it, which the by-recipe view shows too -->
        <v-list v-if="view === 'merged'" density="compact" class="mt-1">
            <v-list-item v-for="line in mergedLines" :key="line['key']" data-test="merged-line">
                <template #prepend>
                    <v-checkbox-btn data-test="merged-include" color="success" :model-value="line.checked" :indeterminate="line.indeterminate"
                                    :aria-label="line.food?.name" @update:model-value="setMergedLineChecked(line, !line.checked)"></v-checkbox-btn>
                </template>
                <v-list-item-title>
                    {{ [mergedAmount(line), line.food?.name].filter(Boolean).join(' ') }}<food-status-cues :food="line.food as Food"></food-status-cues>
                </v-list-item-title>
                <v-list-item-subtitle>{{ line.sources.join(', ') }}</v-list-item-subtitle>
            </v-list-item>
        </v-list>

        <v-expansion-panels v-show="view === 'recipes'" data-test="by-recipe" multiple variant="accordion" class="mt-3">
            <v-expansion-panel v-for="e in entries" :key="e.id!" eager data-test="mealplan-entry">
                <v-expansion-panel-title>
                    <div class="d-flex align-center flex-grow-1 text-start">
                        <v-checkbox-btn data-test="entry-include" class="flex-grow-0 flex-shrink-0" color="success" :model-value="included[e.id!]" :disabled="added.has(e.id!)"
                                        :aria-label="e.recipe!.name" @update:model-value="included[e.id!] = !!$event" @click.stop></v-checkbox-btn>
                        <div class="flex-grow-1 me-2 text-start">
                            <div data-test="entry-title">{{ e.recipe!.name }}</div>
                            <div class="text-body-small text-medium-emphasis" data-test="entry-meta">{{ meta(e) }}</div>
                        </div>
                        <v-chip v-if="added.has(e.id!)" size="small" color="success" variant="tonal" data-test="just-added">{{ $t('Added') }}</v-chip>
                        <v-chip v-else-if="e.shopping" size="small" variant="tonal" data-test="already-listed">{{ $t('OnShoppingList') }}</v-chip>
                    </div>
                </v-expansion-panel-title>
                <v-expansion-panel-text eager>
                    <recipe-shopping-preview :ref="(el: any) => rememberPreview(e.id!, el)" external-commit quiet :recipe="e.recipe!" :meal-plan="e" :host-lists="lists" hide-help @vue:mounted="previewsMounted++"></recipe-shopping-preview>
                </v-expansion-panel-text>
            </v-expansion-panel>
        </v-expansion-panels>

        <!-- the sub-recipes the planned dishes could be made with, once each, with the dishes they are for: one answer applies to every dish that offers it -->
        <template v-if="view === 'prep'">
            <v-list density="compact" class="mt-1" data-test="prep-section">
                <v-list-item v-for="p in prepLines" :key="p.recipe.id!" data-test="prep-line">
                    <v-list-item-title>{{ p.recipe.name }}<food-status-cues :food="p.food as Food"></food-status-cues></v-list-item-title>
                    <v-list-item-subtitle>{{ $t('PrepFor') }} {{ p.forNames.join(', ') }}</v-list-item-subtitle>
                    <template #append>
                        <span v-if="p.locked" class="text-body-small text-medium-emphasis me-2">{{ $t('AlreadyPlanned') }}</span>
                        <prep-toggle-button :model-value="p.on" :kind="p.kind" :name="p.recipe.name" :disabled="p.locked" @update:model-value="setPrep(p, $event)"></prep-toggle-button>
                    </template>
                </v-list-item>
            </v-list>
        </template>
        </template>

        <template #actions>
            <v-btn color="success" prepend-icon="$shopping" data-test="add-to-shopping" :disabled="!canAdd" :loading="adding" @click="addToShopping()">
                {{ $t('Add_to_Shopping') }}
            </v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">
import {resolveStartingDay} from '@/utils/mealplan_agenda'
import {computed, reactive, ref, watch} from 'vue'
import {useI18n} from 'vue-i18n'
import {DateTime} from 'luxon'
import {Food, MealPlan, Recipe, ShoppingList} from '@/openapi'
import {api} from '@/api/client'
import DialogShell from '@/components/dialogs/DialogShell.vue'
import DateInput from '@/components/inputs/DateInput.vue'
import ModelSelect from '@/components/inputs/ModelSelect.vue'
import RecipeShoppingPreview from '@/components/display/RecipeShoppingPreview.vue'
import FoodStatusCues from '@/components/display/FoodStatusCues.vue'
import PrepToggleButton from '@/components/display/PrepToggleButton.vue'
import {PreparedMessage, useMessageStore} from '@/stores/MessageStore'
import RequestState from '@/components/common/RequestState.vue'
import {useApiRequest} from '@/composables/useApiRequest'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {fetchAllPages} from '@/utils/paging_utils'
import {amountWithUnit} from '@/utils/pantry_utils'
import {mergeShoppingRows, setMergedLineChecked, type MergedLine} from '@/utils/mealplan_shopping'

const {t} = useI18n()
const emit = defineEmits(['created'])
const dialog = defineModel<boolean>({default: false})

const range = ref<Date[]>([])
const lists = ref<ShoppingList[]>([])
const entries = ref<MealPlan[]>([])
const adding = ref(false)

const planRead = useApiRequest((_signal, params: {fromDate: string, toDate: string}) =>
    fetchAllPages((page, pageSize) => api().apiMealPlanList({...params, page, pageSize})), {keep: 'clear'})
const loading = computed(() => planRead.state === 'loading')

/** whether an entry goes on the list: an entry that already has shopping starts out left off, and one just added cannot be added again */
const included = reactive<Record<number, boolean>>({})
const added = reactive(new Set<number>())
const previews = new Map<number, InstanceType<typeof RecipeShoppingPreview> | null>()
// the merged list reads the reviews' rows, so it is worked out again once they have mounted
const previewsMounted = ref(0)
const view = ref<'merged' | 'recipes' | 'prep'>('merged')

const rememberPreview = (id: number, el: InstanceType<typeof RecipeShoppingPreview> | null) => { previews.set(id, el) }
const toAdd = computed(() => entries.value.filter(e => included[e.id!] && !added.has(e.id!)))
const canAdd = computed(() => toAdd.value.length > 0 && !loading.value && !adding.value)
const mergedLines = computed(() => {
    void previewsMounted.value
    return mergeShoppingRows(toAdd.value.flatMap(e => previews.get(e.id!)?.rows ?? []))
})
/** each sub-recipe the planned dishes offer, once, with the dishes it is for (in plan order) and whether it is made or already planned for all of them */
const prepLines = computed(() => {
    void previewsMounted.value
    const lines = new Map<number, {recipe: Recipe, kind: 'food' | 'embedded', forNames: string[], entryIds: number[], on: boolean, locked: boolean, food?: Food | null}>()
    toAdd.value.forEach(e => (previews.get(e.id!)?.prepRows ?? []).forEach(row => {
        const line = lines.get(row.recipe.id!) ?? {recipe: row.recipe, kind: row.kind, forNames: [], entryIds: [], on: true, locked: true, food: row.food as Food | undefined}
        if (!line.forNames.includes(e.recipe!.name!)) line.forNames.push(e.recipe!.name!)
        line.entryIds.push(e.id!)
        line.on = line.on && row.on
        line.locked = line.locked && row.locked
        lines.set(row.recipe.id!, line)
    }))
    return [...lines.values()]
})
// the Prep tab goes when nothing offers a sub-recipe any more (the entries were unticked): the view falls back to the foods
watch(prepLines, lines => { if (!lines.length && view.value === 'prep') view.value = 'merged' })
const setPrep = (line: {recipe: Recipe, entryIds: number[]}, make: boolean) => line.entryIds.forEach(id => previews.get(id)?.setMake(line.recipe.id!, make))
const mergedAmount = (line: MergedLine) => amountWithUnit({amount: Number(line.amount.toFixed(2)), unit: line.unit})

function week(start: Date): Date[] {
    return Array.from({length: 7}, (_, i) => DateTime.fromJSDate(start).plus({days: i}).toJSDate())
}

watch(dialog, opened => {
    if (!opened) return
    added.clear()
    range.value = week(DateTime.now().minus({days: 1}).startOf('day').toJSDate())
}, {immediate: true})

// a read that failed leaves no entries: those of the dates before must not be added
watch(() => planRead.data, rows => {
    entries.value = (rows ?? []).filter(r => r.recipe != null)
    if (!rows) return
    Object.keys(included).forEach(k => delete included[Number(k)])
    entries.value.forEach(e => { included[e.id!] = !e.shopping })
}, {flush: 'sync'})

watch(range, days => {
    if (!dialog.value) return
    if (!days?.length) {
        planRead.abort()
        entries.value = []
        return
    }
    const times = days.map(d => d.getTime())
    const fromDate = DateTime.fromMillis(Math.min(...times)).toISODate()!
    const toDate = DateTime.fromMillis(Math.max(...times)).toISODate()!
    planRead.run({fromDate, toDate})
}, {immediate: true})

function meta(e: MealPlan): string {
    const from = e.fromDate as unknown
    const day = from instanceof Date ? DateTime.fromJSDate(from) : DateTime.fromISO(String(from))
    return [day.toLocaleString({weekday: 'short', month: 'numeric', day: 'numeric'}), e.mealType?.name, `${t('Servings')}: ${e.servings}`].filter(Boolean).join(' · ')
}

/** each included entry is committed on its own, in turn; one that fails keeps the dialog open and the ones before it stay added */
async function addToShopping() {
    adding.value = true
    let failed = false
    let any = false
    try {
        for (const e of toAdd.value) {
            const ok = await previews.get(e.id!)?.createShoppingListRecipe()
            if (ok) {
                added.add(e.id!)
                included[e.id!] = false
                any = true
            } else {
                failed = true
            }
        }
    } finally {
        adding.value = false
    }
    if (any) emit('created')
    if (!failed && any) {
        useMessageStore().addPreparedMessage(PreparedMessage.CREATE_SUCCESS)
        dialog.value = false
    }
}
</script>

<style scoped>
/* the review inside a panel already has its own spacing: the panel's side padding on top of it squeezes the names on a phone */
.v-expansion-panel-text :deep(.v-expansion-panel-text__wrapper) { padding-inline: 0; }
</style>
