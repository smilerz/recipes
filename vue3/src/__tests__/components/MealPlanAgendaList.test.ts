/**
 * MealPlanAgendaList: the phone's meal plan - a list of days starting today instead of a calendar grid.
 * It starts with 3 days, grows with "Load more" at the bottom and "Load previous" above the first screen,
 * and reports taps (add on a day, edit on an entry) to the view that hosts the dialogs.
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {DateTime} from 'luxon'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'
import {makeMealPlan, makeMealType, makeRecipeOverview} from '@/__tests__/factories'
import {setTestDisplay} from '@/__tests__/testDisplay'
import {makePageScroller, removeScroller, scrollTo} from '@/__tests__/scrollContainer'

vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_key: string, defaultValue: any) => ({value: defaultValue})}))
// the recipe link is resolved by the router; here it only has to build the path and the servings query
vi.mock('vue-router', () => ({
    useRouter: () => ({resolve: (to: any) => ({href: `/recipe/${to.params.id}${to.query?.servings ? `?servings=${to.query.servings}` : ''}`})}),
}))

import MealPlanAgendaList from '@/components/display/MealPlanAgendaList.vue'
import {useMealPlanStore} from '@/stores/MealPlanStore'
import {useMessageStore} from '@/stores/MessageStore'
import {SWIPE_END_DELAY} from '@/composables/useScrollChrome'

const at = (iso: string) => DateTime.fromISO(iso).toJSDate()

function mountList({realImage = false, errorHandler, messages = false}: {realImage?: boolean, errorHandler?: (err: unknown) => void, messages?: boolean} = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const i18n = createI18n({
        legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false,
        messages: {en: {
            Today: 'Today', load_more: 'Load more', LoadPrevious: 'Load previous', JumpToDate: 'Jump to date',
            AgendaAddEntryFor: 'Add entry for {date}', PrepNotPlanned: 'Not planned: {names}', MissingFoods: 'Missing: {names}', AgendaEntryLabel: '{mealType}, {title}', OpenRecipe: 'Open recipe {name}',
        }},
    })
    // the app has made the message store long before a load can fail; a test of a failure has to do the same, from within a setup
    if (messages) mount({setup() { useMessageStore() }, template: '<div/>'}, {global: {plugins: [pinia, i18n]}})
    return mount(MealPlanAgendaList, {
        attachTo: document.body,
        global: {
            ...(errorHandler ? {config: {errorHandler}} : {}),
            plugins: [pinia, i18n],
            // the picker itself is Vuetify's; here it only has to hand over a chosen date
            // the menu's content is teleported and only rendered while open; render it in place so its Today button can be reached
            stubs: {
                VMenu: {name: 'VMenu', props: ['modelValue'], emits: ['update:modelValue'], template: '<div class="menu-stub" :data-open="String(modelValue)"><slot /></div>'},
                // the real one needs a crop component and image; the list only decides where it goes, how big it is and that tapping it is not a lightbox
                ...(realImage ? {} : {RecipeImage: {props: {recipe: Object, width: String, height: String, rounded: String, disableLightbox: Boolean}, template: '<div class="stub-recipe-image" :data-recipe="recipe?.id" :data-width="width" :data-height="height" :data-lightbox-disabled="String(disableLightbox)"/>'}}),
                VDatePicker: {name: 'VDatePicker', props: ['modelValue'], emits: ['update:modelValue'], template: '<div class="date-picker-stub" />'},
            },
        },
    })
}

const days = (w: any) => w.findAll('[data-test="agenda-day"]')
const dayKeys = (w: any) => days(w).map((d: any) => d.attributes('data-date'))

describe('MealPlanAgendaList', () => {
    beforeEach(() => {
        vi.useFakeTimers({toFake: ['Date']})
        vi.setSystemTime(new Date(2026, 10, 23, 9, 0))
        resetApiMock()
        apiMock.apiMealPlanList.mockResolvedValue({results: [], next: null})
        Element.prototype.scrollIntoView = vi.fn()
        document.body.innerHTML = ''
    })
    afterEach(() => vi.useRealTimers())

    it('starts with 3 days beginning today and no earlier day', async () => {
        const w = mountList()
        await flushPromises()
        expect(dayKeys(w)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25'])
    })

    it('loads exactly the days it shows', async () => {
        mountList()
        await flushPromises()
        expect(apiMock.apiMealPlanList).toHaveBeenCalledTimes(1)
        expect(apiMock.apiMealPlanList.mock.calls[0][0]).toMatchObject({fromDate: '2026-11-23', toDate: '2026-11-25'})
    })

    it("marks today's header (styled, and announced as the current date) without writing the word Today", async () => {
        const w = mountList()
        await flushPromises()
        expect(days(w).map((d: any) => d.attributes('data-today'))).toEqual(['true', 'false', 'false'])
        expect(days(w)[0].find('header').attributes('aria-current')).toBe('date')
        expect(days(w)[1].find('header').attributes('aria-current')).toBeUndefined()
        expect(days(w)[0].find('header').text()).not.toContain('Today')
    })

    it('scrolls today to the top of the screen, which leaves the Load previous button above it', async () => {
        const w = mountList()
        await flushPromises()
        const calls = (Element.prototype.scrollIntoView as any).mock.instances
        expect(calls.at(-1)).toBe(days(w)[0].element)
        expect(Element.prototype.scrollIntoView).toHaveBeenLastCalledWith({block: 'start'})
    })

    it('puts Load previous before the first day and Load more after the last', async () => {
        const w = mountList()
        await flushPromises()
        const html = w.html()
        expect(html.indexOf('agenda-load-previous')).toBeLessThan(html.indexOf('agenda-day'))
        expect(html.lastIndexOf('agenda-load-more')).toBeGreaterThan(html.lastIndexOf('agenda-day'))
        const content = w.get('.agenda-content').element
        expect(Array.from(content.children).map(c => c.getAttribute('data-test'))).toEqual(['agenda-load-previous', 'agenda-day', 'agenda-day', 'agenda-day', 'agenda-load-more'])
    })

    it('Load more adds 7 days after the last and loads just those', async () => {
        const w = mountList()
        await flushPromises()
        apiMock.apiMealPlanList.mockClear()

        await w.find('[data-test="agenda-load-more"]').trigger('click')
        await flushPromises()

        expect(dayKeys(w)).toHaveLength(10)
        expect(dayKeys(w).slice(2)).toEqual(['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'])
        expect(apiMock.apiMealPlanList.mock.calls[0][0]).toMatchObject({fromDate: '2026-11-26', toDate: '2026-12-02'})
    })

    it('Load previous adds 7 earlier days before the first and loads just those', async () => {
        const w = mountList()
        await flushPromises()
        apiMock.apiMealPlanList.mockClear()

        await w.find('[data-test="agenda-load-previous"]').trigger('click')
        await flushPromises()

        expect(dayKeys(w)[0]).toBe('2026-11-16')
        expect(dayKeys(w)).toHaveLength(10)
        expect(apiMock.apiMealPlanList.mock.calls[0][0]).toMatchObject({fromDate: '2026-11-16', toDate: '2026-11-22'})
    })

    it('shows Load previous as busy while the earlier days load, and ready again afterwards', async () => {
        const w = mountList()
        await flushPromises()
        let finish: (page: unknown) => void = () => {}
        apiMock.apiMealPlanList.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
        const button = () => w.find('[data-test="agenda-load-previous"]')

        await button().trigger('click')
        expect(button().classes()).toContain('v-btn--loading')

        finish({results: [], next: null})
        await flushPromises()
        expect(button().classes()).not.toContain('v-btn--loading')
    })

    it('does not fail when the list is closed while the earlier days are still loading', async () => {
        const errorHandler = vi.fn()
        const w = mountList({errorHandler})
        await flushPromises()
        let finish: (page: unknown) => void = () => {}
        apiMock.apiMealPlanList.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
        const unhandled: unknown[] = []
        const onUnhandled = (reason: unknown) => { unhandled.push(reason) }
        process.on('unhandledRejection', onUnhandled)

        try {
            await w.find('[data-test="agenda-load-previous"]').trigger('click')
            w.unmount()
            finish({results: [], next: null})
            await flushPromises()
        } finally {
            process.off('unhandledRejection', onUnhandled)
        }

        expect(unhandled).toEqual([])
        // what a click handler throws after the await goes to the app's error handler, not to the process
        expect(errorHandler).not.toHaveBeenCalled()
    })

    it('keeps the reader in place when earlier days are added above', async () => {
        const w = mountList()
        await flushPromises()
        const container = document.documentElement
        let scrollTop = 0
        Object.defineProperty(container, 'scrollTop', {get: () => scrollTop, set: (v: number) => { scrollTop = v }, configurable: true})
        Object.defineProperty(container, 'scrollHeight', {get: () => days(w).length * 100, configurable: true})

        await w.find('[data-test="agenda-load-previous"]').trigger('click')
        await flushPromises()

        // 7 days of 100px were added above, so the same content stays under the finger
        expect(scrollTop).toBe(700)
        removeScroller()
    })

    it('shows an entry on its day, labelled with its meal type for screen readers', async () => {
        const w = mountList()
        const store = useMealPlanStore()
        await flushPromises()
        store.plans.set(1, makeMealPlan({id: 1, recipe: makeRecipeOverview({name: 'Cider Margarita'}), mealType: makeMealType({name: 'Bar Menu', color: '#ff0000'}), fromDate: at('2026-11-24T12:00')}))
        await flushPromises()

        const entries = days(w)[1].findAll('[data-test="agenda-entry"]')
        expect(entries).toHaveLength(1)
        expect(entries[0].text()).toContain('Cider Margarita')
        expect(entries[0].attributes('aria-label')).toBe('Bar Menu, Cider Margarita')
    })

    it('does not write the meal type out as visible text, only as a coloured bar', async () => {
        const w = mountList()
        const store = useMealPlanStore()
        await flushPromises()
        store.plans.set(1, makeMealPlan({id: 1, recipe: makeRecipeOverview({name: 'Cider Margarita'}), mealType: makeMealType({name: 'Bar Menu', color: '#ff0000'}), fromDate: at('2026-11-24T12:00')}))
        await flushPromises()

        const entry = days(w)[1].find('[data-test="agenda-entry"]')
        expect(entry.text()).not.toContain('Bar Menu')
        const bar = entry.find('[data-test="agenda-entry-bar"]')
        expect(bar.attributes('data-colored')).toBe('true')
        expect(bar.attributes('style')).toContain('rgb(255, 0, 0)')
    })

    it('draws a differently styled bar when the meal type has no colour', async () => {
        const w = mountList()
        const store = useMealPlanStore()
        await flushPromises()
        store.plans.set(1, makeMealPlan({id: 1, mealType: makeMealType({color: ''}), fromDate: at('2026-11-24T12:00')}))
        await flushPromises()

        expect(days(w)[1].find('[data-test="agenda-entry-bar"]').attributes('data-colored')).toBe('false')
    })

    it('repeats a multi-day entry with its full range on every day it covers', async () => {
        const w = mountList()
        const store = useMealPlanStore()
        await flushPromises()
        store.plans.set(1, makeMealPlan({id: 1, fromDate: at('2026-11-24T12:00'), toDate: at('2026-11-25T12:00')}))
        await flushPromises()

        for (const day of [days(w)[1], days(w)[2]]) {
            const range = day.find('[data-test="agenda-entry-range"]')
            expect(range.exists()).toBe(true)
            expect(range.text()).toContain('11/24')
            expect(range.text()).toContain('11/25')
        }
        expect(days(w)[0].find('[data-test="agenda-entry-range"]').exists()).toBe(false)
    })

    it('shows no range on an entry that covers a single day', async () => {
        const w = mountList()
        const store = useMealPlanStore()
        await flushPromises()
        store.plans.set(1, makeMealPlan({id: 1, fromDate: at('2026-11-24T12:00')}))
        await flushPromises()
        expect(w.find('[data-test="agenda-entry-range"]').exists()).toBe(false)
    })

    // a dish with a sub-recipe nobody has planned (the syrup of a daiquiri) says so, so it is not found out on the day
    describe('the warning on a dish with a sub-recipe that is not planned', () => {
        const addEntry = async (w: any, gaps: string[] | null) => {
            const store = useMealPlanStore()
            store.plans.set(1, makeMealPlan({id: 1, recipe: makeRecipeOverview({id: 7, name: 'Daiquiri'}), fromDate: at('2026-11-24T12:00')}))
            if (gaps) store.prepGaps = new Map([[1, gaps]])
            await flushPromises()
            return days(w)[1].find('[data-test="agenda-entry"]')
        }

        it('shows a warning that names what is missing', async () => {
            const w = mountList()
            await flushPromises()
            const entry = await addEntry(w, ['Simple syrup', 'Lime cordial'])

            const warning = entry.find('[data-test="agenda-entry-prep-gap"]')
            expect(warning.exists()).toBe(true)
            expect(warning.attributes('aria-label')).toBe('Not planned: Simple syrup, Lime cordial')
        })

        // a phone has no hover, so the warning is a button that shows the words when pressed, not words on the row
        it('is a button, and leaves the row without inline text', async () => {
            const w = mountList()
            await flushPromises()
            const entry = await addEntry(w, ['Simple syrup', 'Lime cordial'])

            expect(entry.find('[data-test="agenda-entry-prep-gap"]').element.tagName).toBe('BUTTON')
            expect(entry.find('[data-test="agenda-entry-prep-gap-text"]').exists()).toBe(false)
            expect(entry.text()).not.toContain('Still to plan')
        })

        it('shows a warning that names the food a dish is missing, though every sub-recipe is planned', async () => {
            const w = mountList()
            await flushPromises()
            await addEntry(w, null)
            useMealPlanStore().missingFoods = new Map([[1, ['Anchovy']]])
            await flushPromises()

            const warning = days(w)[1].find('[data-test="agenda-entry"]').find('[data-test="agenda-entry-prep-gap"]')
            expect(warning.attributes('aria-label')).toBe('Missing: Anchovy')
        })

        it('shows nothing when everything is planned', async () => {
            const w = mountList()
            await flushPromises()
            const entry = await addEntry(w, null)

            expect(entry.find('[data-test="agenda-entry-prep-gap"]').exists()).toBe(false)
            expect(entry.find('[data-test="agenda-entry-prep-gap-text"]').exists()).toBe(false)
        })

        it('pressing it does not open the dish; tapping elsewhere on the row still does', async () => {
            const w = mountList()
            await flushPromises()
            const entry = await addEntry(w, ['Simple syrup'])

            await entry.find('[data-test="agenda-entry-prep-gap"]').trigger('click')
            expect(w.emitted('edit')).toBeUndefined()

            await entry.trigger('click')
            expect(w.emitted('edit')).toHaveLength(1)
        })
    })

    describe('the photo at the start of an entry', () => {
        const addEntry = async (w: any, overrides: Record<string, unknown> = {}) => {
            const store = useMealPlanStore()
            store.plans.set(1, makeMealPlan({id: 1, recipe: makeRecipeOverview({id: 7, name: 'Cider Margarita'}), fromDate: at('2026-11-24T12:00'), ...overrides}))
            await flushPromises()
            return days(w)[1].find('[data-test="agenda-entry"]')
        }

        it('shows the recipe\'s photo before the title', async () => {
            const w = mountList()
            await flushPromises()
            const entry = await addEntry(w)
            const photo = entry.find('[data-test="agenda-entry-photo"]')

            expect(photo.exists()).toBe(true)
            expect(photo.attributes('data-recipe')).toBe('7')
            // document order: the photo comes before the text block
            const html = entry.html()
            expect(html.indexOf('agenda-entry-photo')).toBeLessThan(html.indexOf('agenda-entry-text'))
        })

        it('is square', async () => {
            const w = mountList()
            await flushPromises()
            const photo = (await addEntry(w)).find('[data-test="agenda-entry-photo"]')

            expect(photo.attributes('data-width')).toBe(photo.attributes('data-height'))
            expect(photo.attributes('data-width')).toBeTruthy()
            expect(photo.attributes('data-width')).toBe('56px')
            expect(photo.attributes('data-height')).toBe('56px')
        })

        // the real image: one that could be enlarged is a button of its own with a lightbox behind it
        it('has no lightbox of its own on a real photo, and a tap on it opens the entry', async () => {
            const w = mountList({realImage: true})
            await flushPromises()
            const entry = await addEntry(w, {recipe: makeRecipeOverview({id: 7, name: 'Cider Margarita', image: '/media/margarita.jpg'})})
            const photo = entry.get('[data-test="agenda-entry-photo"]')

            expect(photo.attributes('role')).toBeUndefined()
            expect(w.findComponent({name: 'ImageLightbox'}).exists()).toBe(false)
            await photo.trigger('click')
            expect(w.emitted('edit')).toHaveLength(1)
        })

        it('keeps the spot for an entry without a recipe, so the titles line up', async () => {
            const w = mountList()
            await flushPromises()
            const entry = await addEntry(w, {recipe: undefined, title: 'Leftovers'})

            expect(entry.find('[data-test="agenda-entry-photo"]').exists()).toBe(true)
        })
    })

    describe('the book button on an entry', () => {
        const addEntry = async (w: any, overrides: Record<string, unknown> = {}) => {
            const store = useMealPlanStore()
            store.plans.set(1, makeMealPlan({id: 1, recipe: makeRecipeOverview({id: 7, name: 'Cider Margarita'}), servings: 4, fromDate: at('2026-11-24T12:00'), ...overrides}))
            await flushPromises()
            return days(w)[1].find('[data-test="agenda-entry"]')
        }

        it('opens the recipe in a new tab, at the planned servings', async () => {
            const w = mountList()
            await flushPromises()
            const entry = await addEntry(w)
            const link = entry.find('[data-test="agenda-entry-recipe"]')

            expect(link.attributes('href')).toBe('/recipe/7?servings=4')
            expect(link.attributes('target')).toBe('_blank')
            expect(link.attributes('aria-label')).toBe('Open recipe Cider Margarita')
            // the recipe icon alias, which is the book (see RecipeCard.test.ts)
            expect(entry.findComponent({name: 'VBtn'}).props('icon')).toBe('$recipes')
        })

        it('is left out when the entry has no recipe', async () => {
            const w = mountList()
            await flushPromises()
            const entry = await addEntry(w, {recipe: undefined, title: 'Eat out'})
            expect(entry.find('[data-test="agenda-entry-recipe"]').exists()).toBe(false)
        })

        it('does not also open the entry when it is tapped', async () => {
            const w = mountList()
            await flushPromises()
            const entry = await addEntry(w)

            await entry.find('[data-test="agenda-entry-recipe"]').trigger('click')

            expect(w.emitted('edit')).toBeUndefined()
        })

        it('does not also open the entry when Enter is pressed on it', async () => {
            const w = mountList()
            await flushPromises()
            const entry = await addEntry(w)

            await entry.find('[data-test="agenda-entry-recipe"]').trigger('keydown.enter')

            expect(w.emitted('edit')).toBeUndefined()
        })
    })

    describe('when the days cannot be loaded', () => {
        const retry = (w: any) => w.findAll('button').find((b: any) => b.text() === 'Retry')

        it('says so above the days, and Retry asks again for the days shown', async () => {
            apiMock.apiMealPlanList.mockRejectedValueOnce(new Error('offline'))
                .mockResolvedValue({results: [makeMealPlan({id: 1, title: 'Eat out', recipe: undefined, fromDate: at('2026-11-24T12:00'), toDate: at('2026-11-24T12:00')})], next: null})
            const w = mountList({messages: true})
            await flushPromises()
            expect(retry(w)).toBeDefined()
            expect(days(w)).toHaveLength(3)

            await retry(w).trigger('click')
            await flushPromises()

            expect(apiMock.apiMealPlanList.mock.calls[1][0]).toMatchObject({fromDate: '2026-11-23', toDate: '2026-11-25'})
            expect(retry(w)).toBeUndefined()
            expect(w.text()).toContain('Eat out')
        })

        // the list opens scrolled to today, so anything above the days is off the screen
        it('says so in the bar that stays in view', async () => {
            apiMock.apiMealPlanList.mockRejectedValue(new Error('offline'))
            const w = mountList({messages: true})
            await flushPromises()

            expect(retry(w.findComponent({name: 'ScrollChromeBar'}))).toBeDefined()
        })

        it('says so when "Load more" fails', async () => {
            const w = mountList({messages: true})
            await flushPromises()
            expect(retry(w)).toBeUndefined()
            apiMock.apiMealPlanList.mockRejectedValueOnce(new Error('offline'))

            await w.get('[data-test="agenda-load-more"]').trigger('click')
            await flushPromises()

            expect(retry(w)).toBeDefined()
        })

        it('no longer says so once another day is shown', async () => {
            apiMock.apiMealPlanList.mockRejectedValueOnce(new Error('offline'))
            const w = mountList({messages: true})
            await flushPromises()
            expect(retry(w)).toBeDefined()

            ;(w.vm as any).jumpTo(at('2026-12-10T08:00'))
            await flushPromises()

            expect(retry(w)).toBeUndefined()
        })
    })

    it('shows an empty day as just its header, with no placeholder text', async () => {
        const w = mountList()
        await flushPromises()
        const day = days(w)[0]
        expect(day.findAll('[data-test="agenda-entry"]')).toHaveLength(0)
        expect(day.text()).not.toMatch(/nothing|empty|no entries|planned/i)
        expect(Array.from((day.element as Element).children).map(c => c.tagName)).toEqual(['HEADER'])
        expect(day.text()).toBe(day.get('header').text())
    })

    it('reports the date when the add button of a day is tapped', async () => {
        const w = mountList()
        await flushPromises()
        const add = days(w)[1].find('[data-test="agenda-add"]')
        expect(add.attributes('aria-label')).toContain('Add entry for')

        await add.trigger('click')

        const emitted = w.emitted('add') as any[][]
        expect(emitted).toHaveLength(1)
        expect(DateTime.fromJSDate(emitted[0][0]).toISODate()).toBe('2026-11-24')
    })

    it('reports the entry when it is tapped', async () => {
        const w = mountList()
        const store = useMealPlanStore()
        await flushPromises()
        const plan = makeMealPlan({id: 1, fromDate: at('2026-11-24T12:00')})
        store.plans.set(1, plan)
        await flushPromises()

        await days(w)[1].find('[data-test="agenda-entry"]').trigger('click')

        expect((w.emitted('edit') as any[][])[0][0]).toMatchObject({id: 1})
    })

    // the date menu is Vuetify's; the stub lets a test open it and pick a date, and shows whether it is open
    const openDateMenu = (w: any) => w.findComponent({name: 'VMenu'}).vm.$emit('update:modelValue', true)
    const pickDate = (w: any, value: unknown) => w.findComponent({name: 'VDatePicker'}).vm.$emit('update:modelValue', value)
    const dateMenuOpen = (w: any) => w.find('.menu-stub').attributes('data-open')

    it('jumps to a date picked in the date picker and closes the date menu', async () => {
        const w = mountList()
        await flushPromises()
        await openDateMenu(w)
        expect(dateMenuOpen(w)).toBe('true')
        apiMock.apiMealPlanList.mockClear()

        await pickDate(w, at('2026-12-10T08:00'))
        await flushPromises()

        expect(dayKeys(w)).toEqual(['2026-12-10', '2026-12-11', '2026-12-12'])
        expect(apiMock.apiMealPlanList.mock.calls[0][0]).toMatchObject({fromDate: '2026-12-10', toDate: '2026-12-12'})
        expect(dateMenuOpen(w)).toBe('false')
    })

    it('ignores a value from the date picker that is not a date, but still closes the date menu', async () => {
        const w = mountList()
        await flushPromises()
        await openDateMenu(w)
        apiMock.apiMealPlanList.mockClear()

        await pickDate(w, null)
        await flushPromises()

        expect(dayKeys(w)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25'])
        expect(apiMock.apiMealPlanList).not.toHaveBeenCalled()
        expect(dateMenuOpen(w)).toBe('false')
    })

    it("closes the date menu when the picker's Today button is used", async () => {
        const w = mountList()
        await flushPromises()
        await openDateMenu(w)

        await w.find('[data-test="agenda-picker-today"]').trigger('click')
        await flushPromises()

        expect(dateMenuOpen(w)).toBe('false')
    })

    it('scrolls the day it jumped to to the top', async () => {
        const w = mountList()
        await flushPromises()
        const scrolls = (Element.prototype.scrollIntoView as any).mock
        const before = scrolls.calls.length

        ;(w.vm as any).jumpTo(at('2026-12-10T08:00'))
        await flushPromises()

        expect(scrolls.calls.length).toBe(before + 1)
        expect(scrolls.instances.at(-1)).toBe(days(w)[0].element)
        expect(days(w)[0].attributes('data-date')).toBe('2026-12-10')
    })

    it('has a Today button inside the date picker that returns to today', async () => {
        const w = mountList()
        await flushPromises()
        ;(w.vm as any).jumpTo(at('2026-12-10T08:00'))
        await flushPromises()
        apiMock.apiMealPlanList.mockClear()
        vi.setSystemTime(new Date(2026, 10, 23, 9, 16)) // the days of today were fetched 16 minutes ago: kept, but no longer fresh

        await w.find('[data-test="agenda-picker-today"]').trigger('click')
        await flushPromises()

        expect(dayKeys(w)[0]).toBe('2026-11-23')
        expect(apiMock.apiMealPlanList.mock.calls[0][0]).toMatchObject({fromDate: '2026-11-23'})
    })

    it('does not ask again for the days of today when it returns to them within 15 minutes', async () => {
        const w = mountList()
        await flushPromises()
        ;(w.vm as any).jumpTo(at('2026-12-10T08:00'))
        await flushPromises()
        apiMock.apiMealPlanList.mockClear()
        vi.setSystemTime(new Date(2026, 10, 23, 9, 10))

        await w.find('[data-test="agenda-picker-today"]').trigger('click')
        await flushPromises()

        expect(dayKeys(w)[0]).toBe('2026-11-23')
        expect(apiMock.apiMealPlanList).not.toHaveBeenCalledWith(expect.objectContaining({fromDate: '2026-11-23'}))
    })

    it('goes back to today from a jump', async () => {
        const w = mountList()
        await flushPromises()
        ;(w.vm as any).jumpTo(at('2026-12-10T08:00'))
        await flushPromises()

        await w.find('[data-test="agenda-go-today"]').trigger('click')
        await flushPromises()

        expect(dayKeys(w)[0]).toBe('2026-11-23')
    })
})

// the toolbar (view toggle, Today, jump to date, settings) is the bar of the list: it is pinned while the list is still, and follows the scroll
// like the other bars (out of the way going down, back going up)
describe('MealPlanAgendaList toolbar', () => {
    beforeEach(() => {
        vi.useFakeTimers({toFake: ['Date']})
        vi.setSystemTime(new Date(2026, 10, 23, 9, 0))
        resetApiMock()
        apiMock.apiMealPlanList.mockResolvedValue({results: [], count: 0})
        setTestDisplay({mobileBreakpoint: 9999})
    })

    afterEach(() => {
        removeScroller()
        vi.useRealTimers()
    })

    // the page scrolls the list, as on every other page, so the app's bottom navigation follows the same scroll
    it('is a bar that follows the scroll of the page', async () => {
        // timers are faked before the mount, so the wait below covers the ones the list and its bar start
        vi.useFakeTimers({toFake: ['Date', 'setTimeout', 'clearTimeout']})
        vi.setSystemTime(new Date(2026, 10, 23, 9, 0))
        makePageScroller()
        const w = mountList()
        await flushPromises()
        const bar = () => w.get('.chrome-bar--top')
        expect(bar().text()).toContain('Today')
        // the list scrolled itself into place when it mounted: that is not the user, and it does not hide the bar
        expect(bar().classes()).not.toContain('chrome-bar--collapsed')
        await vi.advanceTimersByTimeAsync(SWIPE_END_DELAY)

        await scrollTo(200)
        expect(bar().classes()).toContain('chrome-bar--collapsed')

        await scrollTo(160)
        await scrollTo(120)
        expect(bar().classes()).not.toContain('chrome-bar--collapsed')
        w.unmount()
    })
})
