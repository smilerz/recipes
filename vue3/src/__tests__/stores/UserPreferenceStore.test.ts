import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { makeUserPreference, makeServerSettings, makeSpace, makeUserSpace, makeUser, makeGroup } from '@/__tests__/factories'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error { response: any; constructor(r: any) { super(); this.response = r } },
}))

vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key: string) => key }),
}))

vi.mock('vuetify', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vuetify')>()),
    useTheme: () => ({ change: vi.fn() }),
}))

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('vue-router', () => ({
    useRouter: () => ({ push }),
}))

// Shared mutable ref so updateTheme's print-mode branch can be toggled per test.
const { printModeRef } = vi.hoisted(() => ({ printModeRef: { value: false } }))
vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => printModeRef,
}))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

import { useUserPreferenceStore } from '@/stores/UserPreferenceStore'
import { useMessageStore } from '@/stores/MessageStore'
import vuetify from '@/vuetify'

describe('UserPreferenceStore', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        push.mockReset().mockResolvedValue(undefined)
    })

    // The roles the backend checks for admin-only actions: has_group_permission (the admin group, superusers always pass) and,
    // for invite links, additionally that the user created the space.
    describe('space roles', () => {
        function asUser({groups = [] as string[], superuser = false, userId = 5, ownerId = 9} = {}) {
            const store = useUserPreferenceStore()
            store.userSettings = makeUserPreference({ user: makeUser({ id: userId, isSuperuser: superuser }) }) as any
            store.activeSpace = makeSpace({ id: 1, createdBy: makeUser({ id: ownerId }) }) as any
            store.userSpaces = [makeUserSpace({ space: 1, groups: groups.map(name => makeGroup({ name })) })] as any
            return store
        }

        it.each([
            [['admin'], true],
            [['user'], false],
            [['guest'], false],
            [[], false],
        ])('isSpaceAdmin for the groups %j is %s', (groups, expected) => {
            expect(asUser({ groups }).isSpaceAdmin).toBe(expected)
        })

        it('treats a superuser as an admin whatever their groups', () => {
            expect(asUser({ groups: ['user'], superuser: true }).isSpaceAdmin).toBe(true)
        })

        it('is not an admin when there is no user space', () => {
            const store = asUser({ groups: ['admin'] })
            store.userSpaces = [] as any
            expect(store.isSpaceAdmin).toBe(false)
        })

        it('isSpaceOwner is true only for the user who created the space', () => {
            expect(asUser({ userId: 5, ownerId: 5 }).isSpaceOwner).toBe(true)
            expect(asUser({ userId: 5, ownerId: 9 }).isSpaceOwner).toBe(false)
        })

        it('canManageInvites needs the owner to also be an admin, as the invite link endpoint does', () => {
            expect(asUser({ groups: ['admin'], userId: 5, ownerId: 5 }).canManageInvites).toBe(true)
            expect(asUser({ groups: ['admin'], userId: 5, ownerId: 9 }).canManageInvites).toBe(false)
            expect(asUser({ groups: ['user'], userId: 5, ownerId: 5 }).canManageInvites).toBe(false)
        })
    })

    describe('initial state', () => {
        it('starts signed out and not initialised, with the default device settings', () => {
            const store = useUserPreferenceStore()
            expect(store.isAuthenticated).toBe(false)
            expect(store.initCompleted).toBe(false)
            expect(store.deviceSettings.shopping_show_checked_entries).toBe(false)
            expect(store.deviceSettings.mealplan_displayPeriod).toBe('week')
            // the meal plan opens on one week that starts yesterday
            expect(store.deviceSettings.mealplan_displayPeriodCount).toBe(1)
            expect(store.deviceSettings.mealplan_startingDayOfWeek).toBe(-1)
            expect(store.deviceSettings.search_itemsPerPage).toBe(50)
        })

        // the search page starts clean: every filter is in the panel until someone moves one onto the page
        it('puts no filter and no saved search on the search page by default', () => {
            const settings = useUserPreferenceStore().deviceSettings
            expect(settings.search_inlineFilters).toEqual([])
            expect(settings.search_savedSearchInline).toBe(false)
            expect(settings.search_savedSearchInPanel).toBe(true)
            expect(settings.search_drawerFilters).toEqual(expect.arrayContaining(['_keywordsGroup', '_foodsGroup', '_booksGroup']))
        })

        // a new filter nobody places is one nobody finds; this is the list a new device really starts with
        it('offers On meal plan in the search drawer by default, right after Make now', () => {
            const filters = useUserPreferenceStore().deviceSettings.search_drawerFilters

            expect(filters).toContain('planned')
            expect(filters.indexOf('planned')).toBe(filters.indexOf('makenow') + 1)
        })
    })

    describe('resetDeviceSettings', () => {
        it('resets device settings to defaults', () => {
            const store = useUserPreferenceStore()
            store.deviceSettings.search_itemsPerPage = 100
            store.deviceSettings.shopping_show_checked_entries = true

            store.resetDeviceSettings()

            expect(store.deviceSettings.search_itemsPerPage).toBe(50)
            expect(store.deviceSettings.shopping_show_checked_entries).toBe(false)
        })
    })

    describe('migrateStaleDeviceSettings', () => {
        // HighlightWhen no longer offers 'substitute' — tri-state onhand
        // covers that signal. Existing users with stale localStorage values
        // must be coerced so the dropdown shows a valid option.
        it("coerces recipe_contextMenuColor 'substitute' to 'onhand'", async () => {
            const {migrateStaleDeviceSettings} = await import('@/stores/UserPreferenceStore')
            const s: any = {recipe_contextMenuColor: 'substitute'}
            migrateStaleDeviceSettings(s)
            expect(s.recipe_contextMenuColor).toBe('onhand')
        })

        it('leaves other values untouched (idempotency)', async () => {
            const {migrateStaleDeviceSettings} = await import('@/stores/UserPreferenceStore')
            for (const v of ['onhand', 'shopping', 'never']) {
                const s: any = {recipe_contextMenuColor: v}
                migrateStaleDeviceSettings(s)
                expect(s.recipe_contextMenuColor).toBe(v)
            }
        })
    })

    describe('loadUserSettings', () => {
        it('sets userSettings and isAuthenticated on success', async () => {
            const store = useUserPreferenceStore()
            const prefs = makeUserPreference()
            apiMock.apiUserPreferenceList.mockResolvedValue([prefs])
            apiMock.apiUnitList.mockResolvedValue({ results: [] })

            await store.loadUserSettings()

            expect(store.userSettings).toEqual(prefs)
            expect(store.isAuthenticated).toBe(true)
        })

        it('writes nothing to the console', async () => {
            const store = useUserPreferenceStore()
            apiMock.apiUserPreferenceList.mockResolvedValue([makeUserPreference()])
            apiMock.apiUnitList.mockResolvedValue({ results: [] })
            const log = vi.spyOn(console, 'log').mockImplementation(() => {})

            await store.loadUserSettings()

            expect(log).not.toHaveBeenCalled()
            log.mockRestore()
        })

        it('does not set isAuthenticated when response is empty', async () => {
            const store = useUserPreferenceStore()
            apiMock.apiUserPreferenceList.mockResolvedValue([])
            apiMock.apiUnitList.mockResolvedValue({ results: [] })

            await store.loadUserSettings()

            expect(store.isAuthenticated).toBe(false)
        })
    })

    describe('loadUserSettings failures', () => {
        it('stays quiet and signed out on a 403', async () => {
            const store = useUserPreferenceStore()
            apiMock.apiUserPreferenceList.mockRejectedValue({response: {status: 403}})

            await store.loadUserSettings()

            expect(useMessageStore().messages).toHaveLength(0)
            expect(store.isAuthenticated).toBe(false)
        })

        it.each([401, 500])('reports a %i as a fetch error', async (status) => {
            const store = useUserPreferenceStore()
            const failure = {response: {status}}
            apiMock.apiUserPreferenceList.mockRejectedValue(failure)

            await store.loadUserSettings()

            expect(useMessageStore().messages.map(m => [m.msg.title, m.data])).toEqual([['FETCH_ERROR', failure]])
            expect(store.isAuthenticated).toBe(false)
        })
    })

    describe('switchSpace', () => {
        const reload = vi.fn()
        beforeEach(() => {
            reload.mockReset()
            vi.stubGlobal('location', {reload})
        })
        afterEach(() => vi.unstubAllGlobals())

        it('switches, loads the new space, goes to the start page and only then reloads', async () => {
            const store = useUserPreferenceStore()
            const next = makeSpace({id: 7, name: 'Next'})
            let loaded: () => void = () => {}
            let arrived: () => void = () => {}
            apiMock.apiSwitchActiveSpaceCreate.mockResolvedValue({})
            apiMock.apiSpaceCurrentRetrieve.mockImplementation(() => new Promise(resolve => loaded = () => resolve(next)))
            push.mockImplementation(() => new Promise<void>(resolve => arrived = resolve))

            store.switchSpace(next)
            await flushPromises()
            expect(apiMock.apiSwitchActiveSpaceCreate.mock.calls).toEqual([[{spaceId: 7}]])
            expect(push).not.toHaveBeenCalled()

            loaded()
            await flushPromises()
            expect(store.activeSpace).toEqual(next)
            expect(push.mock.calls).toEqual([[{name: 'StartPage'}]])
            expect(reload).not.toHaveBeenCalled()

            arrived()
            await flushPromises()
            expect(reload).toHaveBeenCalledTimes(1)
        })

        it('reports a refused switch and stays where it is', async () => {
            const store = useUserPreferenceStore()
            apiMock.apiSwitchActiveSpaceCreate.mockRejectedValue(new Error('no'))

            store.switchSpace(makeSpace({id: 7}))
            await flushPromises()

            expect(useMessageStore().messages.map(m => m.msg.title)).toEqual(['FETCH_ERROR'])
            expect(apiMock.apiSpaceCurrentRetrieve).not.toHaveBeenCalled()
            expect(push).not.toHaveBeenCalled()
            expect(reload).not.toHaveBeenCalled()
        })
    })

    // the settings screens ask whether what is shown has been saved: it differs from what the server last had
    describe('userSettingsDirty', () => {
        it('is clean right after the settings are loaded, and dirty once one is changed', async () => {
            const store = useUserPreferenceStore()
            apiMock.apiUserPreferenceList.mockResolvedValue([makeUserPreference()])
            apiMock.apiUnitList.mockResolvedValue({ results: [] })
            await store.loadUserSettings()
            expect(store.userSettingsDirty).toBe(false)

            store.userSettings.navSticky = !store.userSettings.navSticky

            expect(store.userSettingsDirty).toBe(true)
        })

        it('is clean again once they are saved, and when the change is put back', async () => {
            const store = useUserPreferenceStore()
            const prefs = makeUserPreference()
            apiMock.apiUserPreferenceList.mockResolvedValue([prefs])
            apiMock.apiUnitList.mockResolvedValue({ results: [] })
            await store.loadUserSettings()
            const before = store.userSettings.navSticky

            store.userSettings.navSticky = !before
            apiMock.apiUserPreferencePartialUpdate.mockResolvedValue({...prefs, navSticky: !before})
            await store.updateUserSettings(true)
            expect(store.userSettingsDirty).toBe(false)

            store.userSettings.navSticky = before
            expect(store.userSettingsDirty).toBe(true)
            store.userSettings.navSticky = !before
            expect(store.userSettingsDirty).toBe(false)
        })

        it('tells the caller whether the settings were saved', async () => {
            const store = useUserPreferenceStore()
            const prefs = makeUserPreference()
            apiMock.apiUserPreferenceList.mockResolvedValue([prefs])
            apiMock.apiUnitList.mockResolvedValue({ results: [] })
            await store.loadUserSettings()

            apiMock.apiUserPreferencePartialUpdate.mockResolvedValueOnce(prefs).mockRejectedValueOnce(new Error('offline'))

            expect(await store.updateUserSettings(true)).toBe(true)
            expect(await store.updateUserSettings(true)).toBe(false)
        })

        it('is not dirty before any settings were loaded', () => {
            expect(useUserPreferenceStore().userSettingsDirty).toBe(false)
        })
    })

    describe('activeUserSpace', () => {
        it('returns matching userSpace or null', () => {
            const store = useUserPreferenceStore()
            const us = makeUserSpace({ id: 10, space: 5 })

            store.activeSpace = makeSpace({ id: 5, name: 'Space 5' })
            store.userSpaces = [makeUserSpace({ space: 1 }), us]
            expect(store.activeUserSpace).toEqual(us)

            store.activeSpace = makeSpace({ id: 999 })
            expect(store.activeUserSpace).toBeNull()
        })
    })

    describe('navBarColor', () => {
        it('falls back to the theme tandoor token when no explicit colour is set', () => {
            const store = useUserPreferenceStore()
            store.activeSpace = makeSpace({ navBgColor: '' })
            store.userSettings = makeUserPreference({ navBgColor: '' })
            expect(store.navBarColor).toBe('tandoor')
        })

        it('uses the user colour when set and no space colour', () => {
            const store = useUserPreferenceStore()
            store.activeSpace = makeSpace({ navBgColor: '' })
            store.userSettings = makeUserPreference({ navBgColor: '#123456' })
            expect(store.navBarColor).toBe('#123456')
        })

        it('lets an explicit space colour override the user colour', () => {
            const store = useUserPreferenceStore()
            store.activeSpace = makeSpace({ navBgColor: '#abcdef' })
            store.userSettings = makeUserPreference({ navBgColor: '#123456' })
            expect(store.navBarColor).toBe('#abcdef')
        })
    })

    describe('updateTheme', () => {
        let changeSpy: ReturnType<typeof vi.spyOn>
        beforeEach(() => {
            changeSpy = vi.spyOn(vuetify.theme, 'change').mockImplementation(async () => {})
            printModeRef.value = false
        })
        afterEach(() => {
            changeSpy.mockRestore()
            printModeRef.value = false
        })

        it.each([
            ['TANDOOR', 'light'],
            ['TANDOOR_DARK', 'dark'],
            ['CERULEAN', 'cerulean'],
            ['FLATLY', 'flat'],
            ['DARKLY', 'midnight'],
            ['SLATE', 'slate'],
        ])('maps theme %s to the %s Vuetify theme', (theme, expected) => {
            const store = useUserPreferenceStore()
            store.userSettings = makeUserPreference({ theme: theme as any })
            store.updateTheme()
            expect(changeSpy).toHaveBeenCalledWith(expected)
        })

        it('falls back to light for an unknown/legacy theme value', () => {
            const store = useUserPreferenceStore()
            store.userSettings = makeUserPreference({ theme: 'SUPERHERO' as any })
            store.updateTheme()
            expect(changeSpy).toHaveBeenCalledWith('light')
        })

        it('forces the light theme in print mode regardless of the stored theme', () => {
            printModeRef.value = true
            const store = useUserPreferenceStore()
            store.userSettings = makeUserPreference({ theme: 'DARKLY' as any })
            store.updateTheme()
            expect(changeSpy).toHaveBeenCalledWith('light')
            expect(changeSpy).not.toHaveBeenCalledWith('midnight')
        })
    })

    describe('init', () => {
        it('calls all load functions and sets initCompleted', async () => {
            const store = useUserPreferenceStore()
            apiMock.apiUserPreferenceList.mockResolvedValue([makeUserPreference()])
            apiMock.apiServerSettingsCurrentRetrieve.mockResolvedValue(makeServerSettings())
            apiMock.apiSpaceCurrentRetrieve.mockResolvedValue(makeSpace())
            apiMock.apiUserSpaceAllPersonalList.mockResolvedValue([makeUserSpace()])
            apiMock.apiSpaceList.mockResolvedValue({ results: [makeSpace()] })
            apiMock.apiUnitList.mockResolvedValue({ results: [] })

            await store.init()

            expect(store.initCompleted).toBe(true)
            expect(apiMock.apiUserPreferenceList).toHaveBeenCalled()
            expect(apiMock.apiServerSettingsCurrentRetrieve).toHaveBeenCalled()
            expect(apiMock.apiSpaceCurrentRetrieve).toHaveBeenCalled()
        })
    })
})

describe('UserPreferenceStore reads with no answer from the server', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
    })

    it('reports each of the reads at the start instead of throwing', async () => {
        const failure = Object.assign(new Error('offline'), {name: 'FetchError'})
        for (const method of ['apiUserPreferenceList', 'apiServerSettingsCurrentRetrieve', 'apiSpaceCurrentRetrieve', 'apiUserSpaceAllPersonalList', 'apiSpaceList']) {
            ;(apiMock as any)[method] = vi.fn().mockRejectedValue(failure)
        }
        const addError = vi.spyOn(useMessageStore(), 'addError').mockImplementation(() => {})

        await useUserPreferenceStore().init()

        expect(addError.mock.calls).toEqual(Array(5).fill(['FETCH_ERROR', failure]))
    })
})
