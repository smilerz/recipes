/**
 * MealPlanView chooses between the calendar and the phone's day list, per the device setting mealplan_view:
 * 'auto' (the default) shows the list on a phone and the calendar elsewhere, 'list' / 'calendar' force one.
 * It also hosts the dialogs the list asks for (add on a day, edit an entry).
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'

import {DateTime} from 'luxon'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeMealPlan, makeRecipeOverview} from '@/__tests__/factories'

const display = vi.hoisted(() => ({mobile: true}))

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@vueuse/core', async (imp) => {
    const {ref} = await import('vue')
    return {...(await imp<any>()), useStorage: (_key: string, defaultValue: any) => ref(defaultValue)}
})
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))
vi.mock('vue-router', () => ({useRouter: () => ({push: vi.fn(), replace: vi.fn()}), useRoute: () => ({query: {}})}))
vi.mock('vue-simple-calendar', () => ({
    CalendarView: {props: ['startingDayOfWeek'], template: '<div class="stub-calendar" :data-first-day="startingDayOfWeek"><slot name="header" :headerProps="{}" /></div>'},
    CalendarViewHeader: {template: '<div />'},
}))

import MealPlanView from '@/components/display/MealPlanView.vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'
import {useMealPlanStore} from '@/stores/MealPlanStore'
import {useMessageStore} from '@/stores/MessageStore'

function mountView(view?: 'auto' | 'list' | 'calendar', settings: Record<string, unknown> = {}, {messages = false} = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)
    if (view) (useUserPreferenceStore().deviceSettings as any).mealplan_view = view
    Object.assign(useUserPreferenceStore().deviceSettings, settings)
    // Vuetify reads the window width when it is created: 500 is a phone (md breakpoint), 1400 a desktop
    window.innerWidth = display.mobile ? 500 : 1400
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {List: 'List', Calendar: 'Calendar', Settings: 'Settings'}}, missingWarn: false, fallbackWarn: false})
    // the app has made the message store long before a load can fail; a test of a failure has to do the same, from within a setup
    if (messages) mount({setup() { useMessageStore() }, template: '<div/>'}, {global: {plugins: [pinia, i18n]}})
    return mount(MealPlanView, {
        attachTo: document.body,
        global: {
            plugins: [pinia, i18n],
            stubs: {
                MealPlanCalendarHeader: {template: '<div class="stub-calendar-header"><div class="slot-start"><slot name="actions" /></div><div class="slot-end"><slot name="end-actions" /></div></div>'},
                MealPlanShoppingDialog: {
                    props: ['modelValue'],
                    template: '<div class="stub-shopping" :data-open="String(modelValue)" />',
                },
                MealPlanSettingsDrawer: {
                    props: ['modelValue', 'showingCalendar'],
                    template: '<div class="stub-settings-drawer" :data-open="String(modelValue)" :data-calendar="String(showingCalendar)" />',
                },
                MealPlanAgendaList: {
                    emits: ['add', 'edit'],
                    template: `<div class="stub-agenda"><div class="slot-start"><slot name="toolbar-start" /></div><div class="slot-end"><slot name="toolbar-end" /></div>
                        <button class="stub-add" @click="$emit('add', new Date(2026, 10, 24))" />
                        <button class="stub-edit" @click="$emit('edit', {id: 5})" /></div>`,
                },
                ModelEditDialog: {
                    props: ['modelValue', 'item', 'itemDefaults'],
                    template: '<div class="stub-model-edit-dialog" :data-open="String(modelValue)" :data-item-id="item?.id" :data-from="itemDefaults?.fromDate?.getDate()" />',
                },
            },
        },
    })
}

describe('MealPlanView', () => {
    beforeEach(() => {
        resetApiMock()
        apiMock.apiMealPlanList.mockResolvedValue({results: [], next: null})
        display.mobile = true
        document.body.innerHTML = ''
    })

    // the warning icon on the day list and the calendar needs the gaps worked out whenever the plan changes
    it('looks for dishes with an unplanned sub-recipe when entries are added to the plan', async () => {
        apiMock.apiRecipeRelatedList = vi.fn().mockResolvedValue([{id: 2, name: 'Simple syrup'}])
        mountView('list')
        await flushPromises()
        const soon = DateTime.now().plus({days: 2}).toJSDate()

        useMealPlanStore().plans.set(1, makeMealPlan({id: 1, recipe: makeRecipeOverview({id: 7}), fromDate: soon, toDate: soon}))
        await flushPromises()

        expect(apiMock.apiRecipeRelatedList).toHaveBeenCalledWith({id: 7})
        expect(useMealPlanStore().prepGaps.get(1)).toEqual(['Simple syrup'])
    })

    it('a Ctrl-drag copy of an entry never asks the server to add its shopping lines', async () => {
        const wrapper = mountView('calendar')
        await flushPromises()
        const entry = makeMealPlan({id: 31, shopping: true, recipe: makeRecipeOverview({id: 7})})
        useMealPlanStore().plans.set(31, entry)
        const createObject = vi.spyOn(useMealPlanStore(), 'createObject').mockResolvedValue(undefined as any)
        const updateObject = vi.spyOn(useMealPlanStore(), 'updateObject').mockResolvedValue(undefined as any)
        const originalFrom = entry.fromDate.getTime()
        ;(wrapper.vm as any).currentlyDraggedMealplan = {originalItem: {mealPlan: entry}}

        ;(wrapper.vm as any).dropCalendarItemOnDate(undefined, DateTime.now().plus({days: 3}).toJSDate(), {ctrlKey: true})

        expect(createObject).toHaveBeenCalledTimes(1)
        expect((createObject.mock.calls[0][0] as any).addshopping).toBeUndefined()
        // a copy on the day it was dropped on, at the entry's own time; the entry itself stays where it was
        const copy = createObject.mock.calls[0][0] as any
        const target = DateTime.now().plus({days: 3})
        expect(DateTime.fromJSDate(copy.fromDate).toISODate()).toBe(target.toISODate())
        expect(DateTime.fromJSDate(copy.fromDate).toFormat('HH:mm:ss')).toBe(DateTime.fromMillis(originalFrom).toFormat('HH:mm:ss'))
        expect(copy.recipe.id).toBe(7)
        expect(entry.fromDate.getTime()).toBe(originalFrom)
        expect(updateObject).not.toHaveBeenCalled()
    })

    it('shows the day list on a phone by default', async () => {
        const w = mountView()
        await flushPromises()
        expect(w.find('.stub-agenda').exists()).toBe(true)
        expect(w.find('.stub-calendar').exists()).toBe(false)
    })

    it('shows the calendar on a larger screen by default', async () => {
        display.mobile = false
        const w = mountView()
        await flushPromises()
        expect(w.find('.stub-calendar').exists()).toBe(true)
        expect(w.find('.stub-agenda').exists()).toBe(false)
    })

    it('shows the day list on a larger screen when the setting says list', async () => {
        display.mobile = false
        const w = mountView('list')
        await flushPromises()
        expect(w.find('.stub-agenda').exists()).toBe(true)
        expect(w.find('.stub-calendar').exists()).toBe(false)
    })

    it('shows the calendar on a phone when the setting says calendar', async () => {
        const w = mountView('calendar')
        await flushPromises()
        expect(w.find('.stub-calendar').exists()).toBe(true)
        expect(w.find('.stub-agenda').exists()).toBe(false)
    })

    it('leaves loading to the day list, which loads the days it shows', async () => {
        const w = mountView()
        await flushPromises()
        expect(apiMock.apiMealPlanList).not.toHaveBeenCalled()

        // the calendar does not load for itself, so the view does when it takes over
        await w.find('[data-test="mealplan-view-calendar"]').trigger('click')
        await flushPromises()
        expect(apiMock.apiMealPlanList).toHaveBeenCalled()
    })

    it('switches from the list to the calendar with the toggle, and remembers it', async () => {
        const w = mountView()
        await flushPromises()

        await w.find('[data-test="mealplan-view-calendar"]').trigger('click')
        await flushPromises()

        expect((useUserPreferenceStore().deviceSettings as any).mealplan_view).toBe('calendar')
        expect(w.find('.stub-calendar').exists()).toBe(true)
    })

    it('switches from the calendar to the list with the toggle, and remembers it', async () => {
        display.mobile = false
        const w = mountView()
        await flushPromises()

        await w.find('[data-test="mealplan-view-list"]').trigger('click')
        await flushPromises()

        expect((useUserPreferenceStore().deviceSettings as any).mealplan_view).toBe('list')
        expect(w.find('.stub-agenda').exists()).toBe(true)
    })

    it.each([
        ['the day list', true, 'false'],
        ['the calendar', false, 'true'],
    ])('opens the settings drawer from the gear in %s, telling it whether the calendar is showing', async (_name, mobile, calendarShowing) => {
        display.mobile = mobile
        const w = mountView()
        await flushPromises()
        expect(w.find('.stub-settings-drawer').attributes('data-open')).toBe('false')

        await w.find('[data-test="mealplan-settings"]').trigger('click')
        await flushPromises()

        expect(w.find('.stub-settings-drawer').attributes('data-open')).toBe('true')
        expect(w.find('.stub-settings-drawer').attributes('data-calendar')).toBe(calendarShowing)
    })

    it.each([
        ['the day list', true],
        ['the calendar', false],
    ])('puts the view toggle at the start and the settings gear at the far end of %s', async (_name, mobile) => {
        display.mobile = mobile
        const w = mountView()
        await flushPromises()

        expect(w.find('.slot-start [data-test="mealplan-view-list"]').exists()).toBe(true)
        expect(w.find('.slot-start [data-test="mealplan-settings"]').exists()).toBe(false)
        expect(w.find('.slot-end [data-test="mealplan-settings"]').exists()).toBe(true)
    })

    it.each([
        ['the day list', true],
        ['the calendar', false],
    ])('has a shopping button beside the gear in %s that opens the meal plan shopping dialog', async (_name, mobile) => {
        display.mobile = mobile
        const w = mountView()
        await flushPromises()
        expect(w.find('.stub-shopping').attributes('data-open')).toBe('false')
        expect(w.find('.slot-end [data-test="mealplan-shopping"]').exists()).toBe(true)

        await w.find('[data-test="mealplan-shopping"]').trigger('click')
        await flushPromises()

        expect(w.find('.stub-shopping').attributes('data-open')).toBe('true')
    })

    it.each([
        [-1, new Date(2026, 11, 23, 9, 0), '2'],  // yesterday: today is a Wednesday, so the week starts on Tuesday (2)
        [0, new Date(2026, 11, 23, 9, 0), '0'],   // a weekday chosen stays
    ])('hands the calendar the weekday its week starts on (setting %s)', async (setting, now, expected) => {
        vi.useFakeTimers({toFake: ['Date']})
        vi.setSystemTime(now)
        try {
            display.mobile = false
            const w = mountView(undefined, {mealplan_startingDayOfWeek: setting})
            await flushPromises()
            expect(w.find('.stub-calendar').attributes('data-first-day')).toBe(expected)
        } finally {
            vi.useRealTimers()
        }
    })

    it('opens the new entry dialog for the day whose add button was tapped', async () => {
        const w = mountView()
        await flushPromises()

        await w.find('.stub-add').trigger('click')
        await flushPromises()

        const dialogs = w.findAll('.stub-model-edit-dialog')
        const opened = dialogs.filter(d => d.attributes('data-open') === 'true')
        expect(opened).toHaveLength(1)
        expect(opened[0].attributes('data-from')).toBe('24')
    })

    it('opens the entry that was tapped for editing', async () => {
        const w = mountView()
        await flushPromises()

        await w.find('.stub-edit').trigger('click')
        await flushPromises()

        const opened = w.findAll('.stub-model-edit-dialog').filter(d => d.attributes('data-open') === 'true')
        expect(opened).toHaveLength(1)
        expect(opened[0].attributes('data-item-id')).toBe('5')
    })

    describe('when the calendar cannot load its period', () => {
        const retry = (w: any) => w.findAll('button').find((b: any) => b.text() === 'Retry')

        it('says so above the calendar, and Retry asks for the same period again', async () => {
            display.mobile = false
            apiMock.apiMealPlanList.mockRejectedValueOnce(new Error('offline'))
            const w = mountView('calendar', {}, {messages: true})
            await flushPromises()
            expect(retry(w)).toBeDefined()
            expect(w.find('.stub-calendar').exists()).toBe(true)

            await retry(w).trigger('click')
            await flushPromises()

            expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(2)
            expect(apiMock.apiMealPlanList.mock.calls[1][0]).toEqual(apiMock.apiMealPlanList.mock.calls[0][0])
            expect(retry(w)).toBeUndefined()
            w.unmount()
        })

        it("leaves the calendar's failure behind when the day list takes its place", async () => {
            display.mobile = false
            apiMock.apiMealPlanList.mockRejectedValueOnce(new Error('offline'))
            const w = mountView('calendar', {}, {messages: true})
            await flushPromises()
            expect(retry(w)).toBeDefined()

            ;(useUserPreferenceStore().deviceSettings as any).mealplan_view = 'list'
            await flushPromises()

            expect(retry(w)).toBeUndefined()
            w.unmount()
        })
    })

    describe('dragging an entry to another day', () => {
        async function drag(entry: any, event: {ctrlKey: boolean} = {ctrlKey: false}) {
            const wrapper = mountView('calendar')
            await flushPromises()
            if (entry) useMealPlanStore().plans.set(entry.id, entry)
            const createObject = vi.spyOn(useMealPlanStore(), 'createObject').mockResolvedValue(undefined as any)
            const updateObject = vi.spyOn(useMealPlanStore(), 'updateObject').mockResolvedValue(undefined as any)
            ;(wrapper.vm as any).currentlyDraggedMealplan = {originalItem: {mealPlan: entry ?? {id: 99}}}
            ;(wrapper.vm as any).dropCalendarItemOnDate(undefined, new Date(2026, 11, 14), event)
            return {wrapper, createObject, updateObject}
        }
        const local = (date: Date) => DateTime.fromJSDate(date).toFormat('yyyy-MM-dd HH:mm:ss')

        it('moves it there at its own time of day, and saves it', async () => {
            const entry = makeMealPlan({id: 31, fromDate: new Date(2026, 11, 2, 18, 30), toDate: new Date(2026, 11, 2, 18, 30)})

            const {wrapper, createObject, updateObject} = await drag(entry)

            expect(createObject).not.toHaveBeenCalled()
            expect(updateObject).toHaveBeenCalledTimes(1)
            const saved = updateObject.mock.calls[0][0] as any
            expect([saved.id, local(saved.fromDate), local(saved.toDate)]).toEqual([31, '2026-12-14 18:30:00', '2026-12-14 18:30:00'])
            wrapper.unmount()
        })

        it('keeps the number of days of an entry that spans several', async () => {
            const entry = makeMealPlan({id: 32, fromDate: new Date(2026, 11, 2, 12, 0), toDate: new Date(2026, 11, 4, 12, 0)})

            const {wrapper, updateObject} = await drag(entry)

            const saved = updateObject.mock.calls[0][0] as any
            expect([local(saved.fromDate), local(saved.toDate)]).toEqual(['2026-12-14 12:00:00', '2026-12-16 12:00:00'])
            wrapper.unmount()
        })

        it('does nothing for an entry the plan no longer holds', async () => {
            const {wrapper, createObject, updateObject} = await drag(undefined)

            expect(createObject).not.toHaveBeenCalled()
            expect(updateObject).not.toHaveBeenCalled()
            wrapper.unmount()
        })
    })
})
