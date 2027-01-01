<template>
    <v-form>
        <settings-section-header :title="$t('Home')"></settings-section-header>

        <!-- Default page -->
        <v-select
            :label="$t('DefaultPage')"
            :hint="$t('DefaultPageHelp')"
            persistent-hint
            v-model="defaultPage"
            :items="defaultPageOptions"
            item-title="label"
            item-value="page"
            density="compact"
            class="mb-4"
        />

        <!-- Meal Plan toggle -->
        <v-label class="text-label-medium text-uppercase text-medium-emphasis d-block mb-1">{{ $t('Meal_Plan') }}</v-label>
        <v-card variant="outlined" class="d-flex align-center ga-2 pa-3 mb-2">
            <v-icon icon="fa-solid fa-calendar-days" size="small" />
            <span class="text-body-medium font-weight-medium flex-grow-1">{{ $t('show_meal_plan_on_home') }}</span>
            <v-switch
                v-model="showMealPlan"
                density="compact"
                hide-details
                color="primary"
                class="flex-grow-0"
            />
        </v-card>

        <!-- Recipe Sections -->
        <v-label class="text-label-medium text-uppercase text-medium-emphasis d-block mb-1 mt-4">{{ $t('Sections') }}</v-label>
        <p class="text-body-medium text-medium-emphasis mb-2">{{ $t('home_sections_help') }}</p>

        <VueDraggable
            v-model="localSections"
            handle=".drag-handle"
        >
            <v-card
                v-for="section in localSections"
                :key="section._key"
                variant="outlined"
                class="d-flex align-start ga-2 pa-3 mb-1 section-row"
            >
                <v-icon
                    class="drag-handle flex-shrink-0"
                    icon="$dragHandle"
                    size="small"
                    :aria-label="$t('DragToReorder')"
                />

                <div class="flex-grow-1 d-flex flex-column ga-1" style="min-height: 48px" @click.stop @mousedown.stop>
                    <span class="text-body-medium font-weight-medium">{{ modeLabel(section.mode) }}</span>
                    <span class="text-body-small text-medium-emphasis">{{ modeDescription(section.mode) }}</span>

                    <div v-if="MODEL_FOR_MODE[section.mode]" style="max-width: 280px">
                        <model-select
                            :model="MODEL_FOR_MODE[section.mode]"
                            v-model="section._filterObj"
                            @update:model-value="(picked: any) => section.filter_id = picked?.id"
                            density="compact"
                            hide-details
                            search-on-load
                            can-clear
                            :placeholder="t('any_random', {target: modeLabel(section.mode)})"
                        />
                    </div>
                    <model-select
                        v-else-if="section.mode === 'created_by'"
                        v-model="section.filter_id"
                        model="User"
                        :items="msAvailableUsers"
                        :object="false"
                        density="compact"
                        hide-details
                        can-clear
                        :placeholder="t('any_random', {target: t('User')})"
                        style="max-width: 280px"
                    />
                    <v-select
                        v-else-if="section.mode === 'rating'"
                        v-model="section.filter_id"
                        :items="ratingOptions"
                        item-title="label"
                        item-value="value"
                        density="compact"
                        hide-details
                        :placeholder="t('default_rating_4')"
                        clearable
                        style="max-width: 280px"
                    />

                    <v-switch
                        v-if="RANDOMIZABLE_MODES.has(section.mode)"
                        v-model="section.randomize"
                        :label="$t('Randomize')"
                        density="compact"
                        hide-details
                        color="primary"
                        class="flex-grow-0"
                    />
                </div>

                <v-btn
                    icon="$delete"
                    variant="plain"
                    size="default"
                    :aria-label="$t('Delete')" :title="$t('Delete')"
                    @click="removeSection(section._key)"
                >
                    <v-icon size="small" icon="$delete" />
                    <v-tooltip activator="parent" location="top">{{ $t('remove_section') }}</v-tooltip>
                </v-btn>
            </v-card>
        </VueDraggable>

        <!-- Add section -->
        <div class="d-flex align-center mt-3 ga-2">
            <v-select
                v-model="newMode"
                :items="availableModes"
                item-title="label"
                item-value="value"
                density="compact"
                hide-details
                :placeholder="$t('add_section')"
                class="flex-grow-1"
            />
            <v-btn
                icon="$create"
                color="primary"
                size="default"
                :disabled="!newMode"
                :aria-label="$t('add_section')" :title="$t('add_section')"
                @click="addSection"
            >
                <v-icon icon="$create" />
            </v-btn>
        </div>

        <!-- Actions -->
        <div class="d-flex align-center mt-4 ga-2">
            <settings-save-bar class="mt-0" :dirty="changed" @save="save"></settings-save-bar>
            <v-spacer />
            <v-btn
                variant="text"
                color="warning"
                prepend-icon="fa-solid fa-rotate-left"
                @click="onResetClick"
            >
                {{ $t('Reset') }}
            </v-btn>
        </div>

        <action-confirm-dialog ref="confirmDialogRef" />
    </v-form>
</template>

<script setup lang="ts">
import SettingsSectionHeader from '@/components/settings/SettingsSectionHeader.vue'
import SettingsSaveBar from '@/components/settings/SettingsSaveBar.vue'
import {ref, onMounted, computed} from "vue"
import {VueDraggable} from "vue-draggable-plus"
import {useI18n} from "vue-i18n"
import {type DefaultPageEnum} from "@/openapi"
import {api} from "@/api/client"
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore"
import {ErrorMessageType, useMessageStore} from "@/stores/MessageStore"
import type {StartPageSection, StartPageSectionMode} from "@/types/settings"
import ModelSelect from "@/components/inputs/ModelSelect.vue"
import ActionConfirmDialog from "@/components/dialogs/ActionConfirmDialog.vue"
import {getGenericModelFromString, type EditorSupportedModels} from "@/types/Models"

const {t} = useI18n()
const userPrefs = useUserPreferenceStore()

// --- Types ---

interface LocalSection extends StartPageSection {
    _key: string
    _filterObj: {id?: number, name?: string, label?: string, displayName?: string} | null
}

// --- Constants ---

const ratingOptions = [
    {value: 1, label: '≥ 1'},
    {value: 2, label: '≥ 2'},
    {value: 3, label: '≥ 3'},
    {value: 4, label: '≥ 4'},
    {value: 5, label: '5'},
]

const ALL_MODES: {value: StartPageSectionMode, label: string}[] = [
    {value: 'recent', label: t('Recently_Viewed')},
    {value: 'new', label: t('New')},
    {value: 'random', label: t('Random')},
    {value: 'rating', label: t('Rating')},
    {value: 'keyword', label: t('Keyword')},
    {value: 'food', label: t('Food')},
    {value: 'books', label: t('Recipe_Book')},
    {value: 'created_by', label: t('Created_By')},
    {value: 'saved_search', label: t('Saved_Filter')},
]

const MODE_DESCRIPTIONS: Record<string, string> = {
    recent: t('section_desc_recent'),
    new: t('section_desc_new'),
    keyword: t('section_desc_keyword'),
    random: t('section_desc_random'),
    created_by: t('section_desc_created_by'),
    rating: t('section_desc_rating'),
    books: t('section_desc_books'),
    food: t('section_desc_food'),
    saved_search: t('section_desc_saved_search'),
}

const DEFAULT_SECTIONS: StartPageSection[] = [
    {mode: 'recent', enabled: true, min_recipes: 10},
    {mode: 'new', enabled: true, min_recipes: 10},
    {mode: 'keyword', enabled: true, min_recipes: 10},
    {mode: 'random', enabled: true, min_recipes: 0},
    {mode: 'created_by', enabled: true, min_recipes: 10},
    {mode: 'rating', enabled: true, min_recipes: 10},
    {mode: 'keyword', enabled: true, min_recipes: 25},
    {mode: 'random', enabled: true, min_recipes: 25},
]

const MODEL_FOR_MODE: Record<string, EditorSupportedModels> = {
    keyword: 'Keyword',
    books: 'RecipeBook',
    food: 'Food',
    saved_search: 'CustomFilter',
}

// Modes whose recipe order is arbitrary, so the per-section randomize toggle applies (D09).
// recent/new are date-ordered and `random` is already random, so they get no toggle.
const RANDOMIZABLE_MODES = new Set<StartPageSectionMode>(['rating', 'keyword', 'books', 'food', 'saved_search', 'created_by'])

// --- State ---

const defaultPage = ref('HOME')
const showMealPlan = ref(true)
const localSections = ref<LocalSection[]>([])
const newMode = ref<StartPageSectionMode | null>(null)
const availableModes = computed(() => ALL_MODES)
const availableUsers = ref<{value: number, label: string}[]>([])
// ModelSelect derives option label/value from the User model (displayName/id); reshape the
// single-fetched {value,label} list to that shape so the created_by picker keeps the shared
// fetch and the displayName-with-fallback label while binding by id.
const msAvailableUsers = computed(() => availableUsers.value.map(u => ({id: u.value, displayName: u.label})))
const confirmDialogRef = ref<InstanceType<typeof ActionConfirmDialog> | null>(null)

const defaultPageOptions = [
    {page: 'HOME', label: t('Home')},
    {page: 'SEARCH', label: t('Search')},
    {page: 'PLAN', label: t('Meal_Plan')},
    {page: 'BOOKS', label: t('Books')},
    {page: 'SHOPPING', label: t('Shopping_list')},
]

let keyCounter = 0
function makeKey(): string {
    return `section-${Date.now()}-${keyCounter++}`
}

// --- Helpers ---

function modeLabel(mode: StartPageSectionMode): string {
    return ALL_MODES.find(m => m.value === mode)?.label ?? mode
}

function modeDescription(mode: StartPageSectionMode): string {
    return MODE_DESCRIPTIONS[mode] ?? ''
}

function toLocalSection(s: StartPageSection): LocalSection {
    // Normalise randomize to a concrete boolean for the switch: undefined means on (D09).
    return {...s, randomize: s.randomize ?? true, _key: makeKey(), _filterObj: null}
}

// --- Actions (local only, no auto-save) ---

async function removeSection(key: string) {
    const idx = localSections.value.findIndex(s => s._key === key)
    if (idx === -1) return
    const confirmed = await confirmDialogRef.value?.open({
        title: t('Delete'),
        message: t('confirm_delete_section', {name: modeLabel(localSections.value[idx].mode)}),
        confirmLabel: t('Delete'),
        confirmColor: 'error',
        confirmIcon: '$delete',
    })
    if (!confirmed) return
    localSections.value.splice(idx, 1)
}

function addSection() {
    if (!newMode.value) return
    const section = toLocalSection({
        mode: newMode.value,
        enabled: true,
        min_recipes: 0,
    })
    localSections.value.push(section)
    newMode.value = null
}

// --- Save (explicit only) ---

/** the sections as they are saved: meal plan first (if enabled), then recipe sections */
function serializeSections(): StartPageSection[] {
        const serialized: StartPageSection[] = []

        if (showMealPlan.value) {
            serialized.push({mode: 'meal_plan', enabled: true})
        }

        for (const s of localSections.value) {
            const out: StartPageSection = {
                mode: s.mode,
                enabled: s.enabled,
            }
            if (s.min_recipes !== undefined) out.min_recipes = s.min_recipes

            const filterId = s._filterObj?.id ?? s.filter_id
            if (filterId && typeof filterId === 'number') {
                out.filter_id = filterId
            }

            if (RANDOMIZABLE_MODES.has(s.mode)) out.randomize = s.randomize !== false

            serialized.push(out)
        }

        return serialized
}

// the sections and default page as the server last had them, to tell whether what is shown was changed and not saved
const savedSnapshot = ref('')
const currentSnapshot = () => JSON.stringify({sections: serializeSections(), defaultPage: defaultPage.value})
const changed = computed(() => savedSnapshot.value !== '' && currentSnapshot() !== savedSnapshot.value)

async function save() {
    try {
        const serialized = serializeSections()
        // what is being sent: a change made while it is on its way is not saved by it
        const sent = currentSnapshot()

        // Save sections and default page
        userPrefs.userSettings.startPageSections = serialized
        userPrefs.userSettings.defaultPage = defaultPage.value as DefaultPageEnum
        if (await userPrefs.updateUserSettings() === false) return
        savedSnapshot.value = sent
    } catch (err: any) {
        useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
    }
}

function resetToDefaults() {
    localSections.value = DEFAULT_SECTIONS.map(s => toLocalSection(s))
    showMealPlan.value = true
}

async function onResetClick() {
    const confirmed = await confirmDialogRef.value?.open({
        title: t('Reset'),
        message: t('confirm_reset_sections'),
        confirmLabel: t('Reset'),
        confirmColor: 'warning',
        confirmIcon: 'fa-solid fa-rotate-left',
    })
    if (confirmed) resetToDefaults()
}

// --- Load & resolve ---

async function resolveFilterObjects() {
    const pending = localSections.value
        .filter(s => s.filter_id && MODEL_FOR_MODE[s.mode])
        .map(async (section) => {
            const genericModel = getGenericModelFromString(MODEL_FOR_MODE[section.mode], t)
            if (genericModel) {
                try {
                    const asked = section.filter_id!
                    const found = await genericModel.retrieve(asked) as LocalSection['_filterObj']
                    if (section.filter_id === asked) section._filterObj = found  // not cleared or replaced meanwhile
                } catch { /* item may have been deleted */ }
            }
        })
    await Promise.all(pending)
}

function loadFromStore() {
    const raw = userPrefs.userSettings?.startPageSections
    const source: StartPageSection[] = Array.isArray(raw) && raw.length > 0 ? raw : [{mode: 'meal_plan', enabled: true}, ...DEFAULT_SECTIONS]

    showMealPlan.value = source.some(s => s.mode === 'meal_plan' && s.enabled)
    const recipeSections = source.filter(s => s.mode !== 'meal_plan')
    localSections.value = recipeSections.map((s: StartPageSection) => toLocalSection(s))
    resolveFilterObjects()

    defaultPage.value = (userPrefs.userSettings.defaultPage as string) || 'HOME'
    savedSnapshot.value = currentSnapshot()
}

// --- Init ---

onMounted(async () => {
    // Wait for store init if it hasn't completed yet (direct URL navigation)
    if (!userPrefs.initCompleted) {
        await userPrefs.init()
    }

    api().apiUserList({}).then(users => {
        availableUsers.value = users.map(u => ({value: u.id!, label: u.displayName ?? `${t('User')} #${u.id}`}))
    }).catch(() => {})

    loadFromStore()
})

// Exposed for testing the reset/delete confirmation flows.
defineExpose({confirmDialogRef, removeSection, onResetClick, resetToDefaults})
</script>

<style scoped>
.drag-handle {
    cursor: grab;
}
</style>
