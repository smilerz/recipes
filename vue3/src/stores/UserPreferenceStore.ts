import {acceptHMRUpdate, defineStore} from 'pinia'
import {useStorage} from "@vueuse/core";
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";
import {ApiApi, ServerSettings, Space, Unit, UserPreference, UserSpace} from "@/openapi";
import {ShoppingGroupingOptions} from "@/types/Shopping";
import {computed, ComputedRef, ref} from "vue";
import {DeviceSettings} from "@/types/settings";
import {useRouter} from "vue-router";
import vuetify from '@/vuetify'
import {useRouteQuery} from "@vueuse/router";
import {DEVICE_SETTINGS_KEY} from "@/utils/deviceSettingsStorage";
import {ACTIVE_SPACE_KEY, USER_PREFERENCE_KEY} from "@/utils/signedInStorage";

const SERVER_SETTINGS_KEY = 'TANDOOR_SERVER_SETTINGS'
const USER_SPACES_KEY = 'TANDOOR_USER_SPACES'
const SPACES_KEY = 'TANDOOR_SPACES'

/**
 * Maps the stored UserPreference.theme enum to a Vuetify theme name. Unknown or dead
 * legacy values (BOOTSTRAP/SUPERHERO from the old Bootstrap frontend) fall back to
 * light. Print mode always forces light (handled in updateTheme). Exported so the
 * theme test can guard it against the CosmeticSettings selector without re-declaring.
 */
export const THEME_MAP: Record<string, string> = {
    TANDOOR: 'light',
    TANDOOR_DARK: 'dark',
    CERULEAN: 'cerulean',
    FLATLY: 'flat',
    DARKLY: 'midnight',
    SLATE: 'slate',
}

/**
 * Rewrites any device-setting values whose domain has shrunk since the
 * setting was first saved. Runs once on store init so stale localStorage
 * entries do not leave the user pinned to a removed option.
 */
export function migrateStaleDeviceSettings(settings: DeviceSettings): DeviceSettings {
    // Cast: 'substitute' is no longer in the recipe_contextMenuColor union,
    // but older localStorage values may still carry it.
    if ((settings.recipe_contextMenuColor as any) === 'substitute') {
        settings.recipe_contextMenuColor = 'onhand'
    }
    return settings
}

export const useUserPreferenceStore = defineStore('user_preference_store', () => {
    /**
     * settings only saved on device to allow per device customization
     */
    let deviceSettings = useStorage(DEVICE_SETTINGS_KEY, getDefaultDeviceSettings(), localStorage, {mergeDefaults: true})
    migrateStaleDeviceSettings(deviceSettings.value)
    /**
     * database user settings, cache in local storage in case application is started offline
     */
    let userSettings = useStorage(USER_PREFERENCE_KEY, {} as UserPreference)
    /** the settings as the server last had them (loaded or saved), to tell whether what is shown has been saved */
    const savedUserSettings = ref('')
    const userSettingsDirty = computed(() => savedUserSettings.value !== '' && JSON.stringify(userSettings.value) !== savedUserSettings.value)
    /**
     * some defaults and values returned by server
     */
    let serverSettings = useStorage(SERVER_SETTINGS_KEY, {} as ServerSettings)
    /**
     * database user settings, cache in local storage in case application is started offline
     */
    let activeSpace = useStorage(ACTIVE_SPACE_KEY, {} as Space)
    /**
     * list of user spaces the user has access to and the relevant permissions, cache in local storage in case application is started offline
     */
    let userSpaces = useStorage(USER_SPACES_KEY, [] as UserSpace[])
    /**
     * list of spaces the user has access and their space settings/Data, cache in local storage in case application is started offline
     */
    let spaces = useStorage(SPACES_KEY, [] as Space[])
    /**
     * some views can be viewed without authentication, this variable centrally detects the authentication state by the response (403) of the settings views
     */
    let isAuthenticated = ref(false)

    /**
     * complete refresh of all data from server completed
     */
    const initCompleted = ref(false)

    /**
     * load the default unit to the store for easy use in editors and more
     */
    const defaultUnitObj = ref<Unit | null>(null)

    /**
     * detect if print mode is activated by checking for "print" query parameter
     */
    const isPrintMode = useRouteQuery('print', false as any, {transform: Boolean})

    const router = useRouter()

    /**
     * holds the active user space if there is one or null if not
     */
    let activeUserSpace: ComputedRef<null | UserSpace> = computed(() => {
        let userSpace: null | UserSpace = null
        userSpaces.value.forEach(us => {
            if (us.space == activeSpace.value.id) {
                userSpace = us
            }
        })
        return userSpace
    })

    /**
     * whether the user is an admin of the active space, as the backend decides it: the admin group, and superusers always pass
     */
    const isSpaceAdmin = computed(() => userSettings.value.user?.isSuperuser === true
        || (activeUserSpace.value?.groups ?? []).some(g => g.name === 'admin'))

    /**
     * whether the user created the active space
     */
    const isSpaceOwner = computed(() => activeSpace.value.createdBy?.id != undefined
        && activeSpace.value.createdBy.id === userSettings.value.user?.id)

    /**
     * invite links need the owner, who also has to be an admin (the invite link endpoint checks both)
     */
    const canManageInvites = computed(() => isSpaceOwner.value && isSpaceAdmin.value)

    /**
     * retrieve user settings from DB
     */
    function loadUserSettings() {
        let api = new ApiApi()
        return api.apiUserPreferenceList().then(r => {
            if (r.length == 1) {
                userSettings.value = r[0]
                savedUserSettings.value = JSON.stringify(userSettings.value)
                isAuthenticated.value = true
                updateTheme()
                loadDefaultUnit()
            } else {
                useMessageStore().addError(ErrorMessageType.FETCH_ERROR, r)
            }
        }).catch(err => {
            if (err.response.status != 403) {
                useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
            }
        })
    }

    /**
     * load the default unit from the backend
     * TODO migrate to nested serializer but requires actually creating the unit as currently its possible the default unit does not exist yet
     */
    function loadDefaultUnit() {
        let api = new ApiApi()

        if (userSettings.value.defaultUnit) {
            api.apiUnitList({query: userSettings.value.defaultUnit}).then(r => {
                r.results.forEach(u => {
                    if (u.name == userSettings.value.defaultUnit) {
                        defaultUnitObj.value = u
                    }
                })
            }).catch(err => {
                if (err.response.status != 403) {
                    useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
                }
            })
        }
    }

    /**
     * persist changes to user settings to DB
     * @return whether they were saved (a failure is reported here, the caller has no error to catch)
     */
    function updateUserSettings(silent: boolean = false): Promise<boolean | void> {
        let api = new ApiApi()

        return api.apiUserPreferencePartialUpdate({user: userSettings.value.user.id!, patchedUserPreference: userSettings.value}).then(r => {
            userSettings.value = r
            savedUserSettings.value = JSON.stringify(userSettings.value)
            updateTheme()
            if (!silent) {
                useMessageStore().addPreparedMessage(PreparedMessage.UPDATE_SUCCESS)
            }
            return true
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
            return false
        })
    }

    /**
     * retrieves server settings from API
     */
    function loadServerSettings() {
        let api = new ApiApi()
        return api.apiServerSettingsCurrentRetrieve().then(r => {
            serverSettings.value = r
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        })
    }

    /**
     * load data for currently active space
     */
    function loadActiveSpace() {
        let api = new ApiApi()
        return api.apiSpaceCurrentRetrieve().then(r => {
            activeSpace.value = r
        }).catch(err => {
            if (err.response.status != 403) {
                useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
            }
        })
    }

    /**
     * load user spaces (permission mapping ot space)
     */
    function loadUserSpaces() {
        let api = new ApiApi()
        return api.apiUserSpaceAllPersonalList().then(r => {
            userSpaces.value = r
        }).catch(err => {
            if (err.response.status != 403) {
                useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
            }
        })
    }

    /**
     * list all spaces (with their data) a user has access to
     */
    // TODO maybe change userspace api to include space as nested property to make this call redundant
    function loadSpaces() {
        let api = new ApiApi()

        return api.apiSpaceList().then(r => {
            spaces.value = r.results
        }).catch(err => {
            if (err.response.status != 403) {
                useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
            }
        })
    }

    /**
     * switch to the given space
     */
    function switchSpace(space: Space) {
        let api = new ApiApi()

        api.apiSwitchActiveSpaceRetrieve({spaceId: space.id!}).then(r => {
            loadActiveSpace().then(() => {
                router.push({name: 'StartPage'}).then(() => {
                    location.reload()
                })
            })
        }).catch(err => {
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        })
    }

    /**
     * resets all device settings to their default value
     */
    function resetDeviceSettings() {
        deviceSettings.value = getDefaultDeviceSettings()
    }

    /**
     * returns a default device settings object
     */
    function getDefaultDeviceSettings(): DeviceSettings {
        return {
            shopping_show_checked_entries: false,
            shopping_show_delayed_entries: false,
            shopping_show_selected_supermarket_only: false,
            shopping_selected_grouping: ShoppingGroupingOptions.CATEGORY,
            shopping_selected_supermarket: null,
            shopping_selected_shopping_lists: [],
            shopping_item_info_created_by: false,
            shopping_item_info_mealplan: true,
            shopping_item_info_recipe: true,
            shopping_input_autocomplete: true,
            shopping_show_debug: false,
            shopping_showFoodImages: false,
            shopping_show_search: true,

            mealplan_view: 'auto',
            mealplan_displayPeriod: 'week',
            mealplan_displayPeriodCount: 1,
            mealplan_startingDayOfWeek: -1, // -1: the week starts yesterday (see resolveStartingDay)
            mealplan_displayWeekNumbers: true,

            recipe_mergeStepOverview: false,
            recipe_overviewShowActions: true,
            recipe_stepShowActions: false,
            recipe_overviewShowCheckboxes: true,
            recipe_stepShowCheckboxes: true,
            recipe_overviewExpanded: false,
            recipe_overviewInlineStatus: false,
            recipe_overviewNotesDisplay: 'bubble',
            recipe_stepInlineStatus: false,
            recipe_stepNotesDisplay: 'bubble',
            recipe_notesTruncateLength: 30,
            recipe_contextMenuColor: 'onhand',
            recipe_substitutesExpandedByDefault: false,
            recipe_showAuthor: true,
            recipe_showTimeChips: true,
            recipe_showServings: true,
            recipe_showFootCreatedBy: true,
            recipe_showFootCreatedDate: true,
            recipe_showFootUpdatedDate: true,
            recipe_showFootImportedFrom: true,
            recipe_keepScreenOn: true,

            search_itemsPerPage: 50,
            search_viewMode: 'grid',
            search_visibleFilters: [],
            search_includeChildren: true,
            search_inlineFilters: [],
            search_drawerFilters: ['_keywordsGroup', '_foodsGroup', '_booksGroup', 'ratingGte', 'unrated', 'servings', 'timescooked', 'makenow', 'planned', 'cookedon', 'createdon', 'totalTime', 'createdby', 'internal'],
            search_savedSearchInline: false,
            search_savedSearchInPanel: true,
            search_showStats: true,

            start_showMealPlan: true,

            general_tableItemsPerPage: 50,
            general_pageSizes: {},
            general_closedHelpAlerts: [],
            general_showModelListDescription: true,

            pantry_stockUpLookbackDays: null,
            pantry_useUpLookbackDays: 7,

            food_hiddenColumns: null,
            food_columnDisplayModes: {},
            food_quickActions: ['shopping', 'recipe', 'pantry'],
            food_treeView: false,
            food_showStats: true,
            food_showColumnHeaders: true,
            food_settingsPinned: false,
            food_swipeEnabled: false,
            food_swipeLeft: ['edit', 'shopping'],
            food_swipeRight: ['pantry', 'delete'],
            food_mobileSubtitle: ['supermarketCategory.name'],
            food_desktopSubtitle: [],
            food_defaultInventoryLocation: null,

            card_showRating: false,
            card_showAuthor: false,
            card_showLastCooked: false,
            card_showNewBadge: false,
            // Off: the server only works out which recipes can be made now when asked (makenow_badge)
            card_showMakeNowBadge: false,
            // Default ON — preserves the prior unconditional "cook time
            // chip in the keyword row" behavior on cards.
            card_show_cook_time: true,
            card_maxKeywords: 3,
            card_visibleMenuItems: ['edit', 'plan', 'shopping', 'properties', 'share', 'duplicate', 'print'],
        }
    }

    /**
     * applies user settings regarding themes/styling
     */
    function updateTheme() {
        if (isPrintMode.value) {
            vuetify.theme.change('light')
            return
        }
        vuetify.theme.change((userSettings.value.theme && THEME_MAP[userSettings.value.theme]) ?? 'light')
    }

    // Nav bar background: an explicit space colour wins, then the user's explicit
    // colour, otherwise fall back to the active theme's `tandoor` token so the nav
    // follows the selected theme's primary (empty = "follow theme").
    const navBarColor = computed(() => activeSpace.value.navBgColor || userSettings.value.navBgColor || 'tandoor')

    let initPromise: Promise<any> | null = null

    function init() {
        if (initPromise) return initPromise
        if (initCompleted.value) return Promise.resolve()

        const promises = [
            loadUserSettings(),
            loadServerSettings(),
            loadActiveSpace(),
            loadUserSpaces(),
            loadSpaces(),
        ]
        updateTheme()

        initPromise = Promise.allSettled(promises).then(() => {
            initCompleted.value = true
            initPromise = null
        })
        return initPromise
    }

    return {
        init,
        deviceSettings,
        userSettings,
        serverSettings,
        activeSpace,
        navBarColor,
        userSpaces,
        spaces,
        activeUserSpace,
        isSpaceAdmin,
        isSpaceOwner,
        canManageInvites,
        isAuthenticated,
        isPrintMode,
        initCompleted,
        defaultUnitObj,
        loadUserSettings,
        loadServerSettings,
        updateUserSettings,
        userSettingsDirty,
        switchSpace,
        resetDeviceSettings,
        loadUserSpaces,
        updateTheme,
    }
})

// enable hot reload for store
if (import.meta.hot) {
    import.meta.hot.accept(acceptHMRUpdate(useUserPreferenceStore, import.meta.hot))
}