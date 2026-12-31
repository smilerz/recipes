import {describe, it, expect, vi, afterEach} from 'vitest'
import {mount} from '@vue/test-utils'
import {reactive} from 'vue'
import {SEARCH_DEBOUNCE_MS} from '@/utils/utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'
import {VRating} from 'vuetify/components'
import FilterField from '@/components/filters/FilterField.vue'
import type {FilterDef} from '@/composables/modellist/types'

function mountField(def: FilterDef, filterValues: Record<string, string> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})

    const setFilter = vi.fn()
    const clearFilter = vi.fn()

    const wrapper = mount(FilterField, {
        props: {
            def,
            getFilter: (key: string) => filterValues[key],
            setFilter,
            clearFilter,
        },
        global: {plugins: [i18n]},
    })
    return {wrapper, setFilter, clearFilter}
}

const RATING_DEF: FilterDef = {
    key: 'ratingGte',
    labelKey: 'RatingGte',
    type: 'rating-unrated',
    unratedKey: 'unrated',
    group: 'Rating',
}

describe('FilterField — rating-unrated (unified rating + unrated control)', () => {
    it('renders an unrated (0) toggle plus a star rating', () => {
        const {wrapper} = mountField(RATING_DEF)
        expect(wrapper.find('.unrated-toggle').exists()).toBe(true)
        expect(wrapper.findComponent(VRating).exists()).toBe(true)
        expect(wrapper.find('.unrated-toggle').attributes('aria-label')).toBe('Unrated')
        expect(wrapper.find('.unrated-toggle').attributes('aria-pressed')).toBe('false')
        expect(mountField(RATING_DEF, {unrated: '1'}).wrapper.find('.unrated-toggle').attributes('aria-pressed')).toBe('true')
        expect(mountField(RATING_DEF, {ratingGte: '3.5'}).wrapper.findComponent(VRating).props('modelValue')).toBe(3.5)
        // nothing chosen, nothing to clear
        expect(wrapper.find('.rating-clear').exists()).toBe(false)
    })

    it('setting the stars back to nothing clears the rating only', () => {
        const {wrapper, setFilter, clearFilter} = mountField(RATING_DEF, {ratingGte: '3'})
        wrapper.findComponent(VRating).vm.$emit('update:modelValue', 0)
        expect(clearFilter.mock.calls).toEqual([['ratingGte']])
        expect(setFilter).not.toHaveBeenCalled()
    })

    it('clicking the 0/unrated toggle sets unrated and clears the rating', async () => {
        const {wrapper, setFilter, clearFilter} = mountField(RATING_DEF)
        await wrapper.find('.unrated-toggle').trigger('click')
        expect(setFilter).toHaveBeenCalledWith('unrated', '1')
        expect(clearFilter).toHaveBeenCalledWith('ratingGte')
    })

    it('selecting a star sets ratingGte and clears unrated', async () => {
        const {wrapper, setFilter, clearFilter} = mountField(RATING_DEF)
        wrapper.findComponent(VRating).vm.$emit('update:modelValue', 3)
        await wrapper.vm.$nextTick()
        expect(setFilter).toHaveBeenCalledWith('ratingGte', '3')
        expect(clearFilter).toHaveBeenCalledWith('unrated')
    })

    it('when unrated is active the star value reads 0 and the toggle is highlighted', () => {
        const {wrapper} = mountField(RATING_DEF, {unrated: '1'})
        expect(wrapper.findComponent(VRating).props('modelValue')).toBe(0)
        // active toggle carries the primary color class (matches the panel's other active toggles)
        expect(wrapper.find('.unrated-toggle').classes().join(' ')).toContain('primary')
    })

    // D06: each rating option has three states — nothing selected = grey (default text); the
    // active choice = primary; the OTHER (inactive) option while its counterpart is active =
    // grey + muted (dimmed). So an option only dims when the other one is actually selected.
    it('greys options by default, colors the active one primary, and mutes the inactive one', () => {
        // nothing selected → both grey (default text), neither primary, neither muted
        const none = mountField(RATING_DEF).wrapper
        expect(none.find('.unrated-toggle').classes()).toContain('text-medium-emphasis')
        expect(none.find('.unrated-toggle').classes()).not.toContain('rating-muted')
        expect(none.findComponent(VRating).props('color')).toBeUndefined()
        expect(none.findComponent(VRating).classes()).toContain('text-medium-emphasis')
        expect(none.findComponent(VRating).classes()).not.toContain('rating-muted')

        // unrated active → toggle primary/full; stars grey + muted (inactive option)
        const un = mountField(RATING_DEF, {unrated: '1'}).wrapper
        expect(un.find('.unrated-toggle').classes()).toContain('text-primary')
        expect(un.find('.unrated-toggle').classes()).not.toContain('rating-muted')
        expect(un.findComponent(VRating).props('color')).toBeUndefined()
        expect(un.findComponent(VRating).classes()).toEqual(expect.arrayContaining(['text-medium-emphasis', 'rating-muted']))

        // a rating active → stars primary/full; toggle grey + muted (inactive option)
        const rated = mountField(RATING_DEF, {ratingGte: '4'}).wrapper
        expect(rated.findComponent(VRating).props('color')).toBe('primary')
        expect(rated.findComponent(VRating).classes()).not.toContain('rating-muted')
        expect(rated.find('.unrated-toggle').classes()).toEqual(expect.arrayContaining(['text-medium-emphasis', 'rating-muted']))
    })

    it('clicking the 0/unrated toggle while already unrated clears unrated (toggles off)', async () => {
        const {wrapper, setFilter, clearFilter} = mountField(RATING_DEF, {unrated: '1'})
        await wrapper.find('.unrated-toggle').trigger('click')
        expect(clearFilter).toHaveBeenCalledWith('unrated')
        expect(setFilter).not.toHaveBeenCalledWith('unrated', '1')
    })

    it('clear button resets both rating and unrated', async () => {
        const {wrapper, clearFilter} = mountField(RATING_DEF, {ratingGte: '4'})
        await wrapper.find('.rating-clear').trigger('click')
        expect(clearFilter).toHaveBeenCalledWith('ratingGte')
        expect(clearFilter).toHaveBeenCalledWith('unrated')
    })

    // Item 2: the vertical divider between the ban toggle and the stars was a
    // stray artifact — the ban glyph already separates the two visually.
    it('renders no vertical divider between the unrated toggle and the stars', () => {
        const {wrapper} = mountField(RATING_DEF)
        expect(wrapper.find('.v-divider').exists()).toBe(false)
    })

    // The ban toggle stays a boxless text-variant icon (no filled button box) so it shares the
    // plain-variant look of the rating stars; its selected/inactive state is carried by color +
    // the shared rating-muted dimming, not a button fill (see the D06 consistency test above).
    it('keeps the unrated toggle boxless (text variant, never a filled button)', () => {
        const active = mountField(RATING_DEF, {unrated: '1'}).wrapper.find('.unrated-toggle').classes()
        const inactive = mountField(RATING_DEF).wrapper.find('.unrated-toggle').classes()
        expect(active).toContain('v-btn--variant-text')
        expect(active).not.toContain('v-btn--variant-flat')
        expect(inactive).toContain('v-btn--variant-text')
    })
})

describe('FilterField — text (typed search)', () => {
    const TEXT_DEF: FilterDef = {key: 'query', labelKey: 'Search', type: 'text', icon: 'fa-solid fa-magnifying-glass'}

    afterEach(() => {
        vi.useRealTimers()
    })

    it('shows the filter\'s current text', () => {
        const {wrapper} = mountField(TEXT_DEF, {query: 'amaro'})
        expect((wrapper.find('input').element as HTMLInputElement).value).toBe('amaro')
    })

    it('sets the filter once typing pauses, not on every keystroke', async () => {
        vi.useFakeTimers()
        const {wrapper, setFilter} = mountField(TEXT_DEF)

        await wrapper.find('input').setValue('ama')
        await wrapper.find('input').setValue('amaro')
        expect(setFilter).not.toHaveBeenCalled()

        vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS)

        expect(setFilter).toHaveBeenCalledTimes(1)
        expect(setFilter).toHaveBeenCalledWith('query', 'amaro')
    })

    it('clears the filter when the text is emptied', async () => {
        vi.useFakeTimers()
        const {wrapper, setFilter} = mountField(TEXT_DEF, {query: 'amaro'})

        await wrapper.find('input').setValue('')
        vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS)

        expect(setFilter).toHaveBeenCalledWith('query', undefined)
    })

    it('follows the filter when it is changed elsewhere (chip removed, Clear all)', async () => {
        const values = reactive<Record<string, string>>({query: 'amaro'})
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const wrapper = mount(FilterField, {
            props: {def: TEXT_DEF, getFilter: (key: string) => values[key], setFilter: vi.fn(), clearFilter: vi.fn()},
            global: {plugins: [i18n]},
        })

        delete values.query
        await wrapper.vm.$nextTick()

        expect((wrapper.find('input').element as HTMLInputElement).value).toBe('')
    })
})

const def = (type: string, extra: Record<string, unknown> = {}) => ({key: 'f', labelKey: 'Label', type, group: 'g', ...extra}) as unknown as FilterDef

describe('FilterField — tristate', () => {
    const buttons = (w: any) => w.findAll('.v-btn')

    it.each([[undefined, 'Any'], ['1', 'Yes'], ['0', 'No']])('marks the choice the filter has (%s)', (value, label) => {
        const {wrapper} = mountField(def('tristate'), value === undefined ? {} : {f: value})
        expect(buttons(wrapper).filter((b: any) => b.classes().includes('v-btn--active')).map((b: any) => b.text())).toEqual([label])
        expect(wrapper.text()).toContain('Label')
    })

    it.each([[undefined, 'Yes', '1'], [undefined, 'No', '0'], ['1', 'Any', undefined]])('from %s, %s sets %s', async (from, label, value) => {
        const {wrapper, setFilter} = mountField(def('tristate'), from === undefined ? {} : {f: from})
        await buttons(wrapper).find((b: any) => b.text() === label)!.trigger('click')
        expect(setFilter.mock.calls).toEqual([['f', value]])
    })
})

describe('FilterField — model select', () => {
    const MODEL_DEF = def('model-select', {modelName: 'Keyword'})

    function mountModel(values: Record<string, string> = {}) {
        const setFilter = vi.fn()
        const wrapper = mount(FilterField, {
            props: {def: MODEL_DEF, getFilter: (key: string) => values[key], setFilter, clearFilter: vi.fn()},
            global: {
                plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})],
                stubs: {ModelSelect: {name: 'ModelSelect', props: ['model', 'modelValue', 'object', 'mode'], emits: ['update:modelValue'], template: '<div/>'}},
            },
        })
        return {select: wrapper.findComponent({name: 'ModelSelect'}), setFilter, wrapper}
    }

    it('gives the picker the model and the chosen id as a number', () => {
        const {select, wrapper} = mountModel({f: '12'})
        expect(select.props()).toMatchObject({model: 'Keyword', modelValue: 12, object: false, mode: 'single'})
        expect(wrapper.text()).toContain('Label')
        expect(mountModel().select.props('modelValue')).toBeNull()
    })

    it.each([[7, '7'], [null, undefined]])('a pick of %s sets the filter to %s', (picked, value) => {
        const {select, setFilter} = mountModel({f: '12'})
        select.vm.$emit('update:modelValue', picked)
        expect(setFilter.mock.calls).toEqual([['f', value]])
    })
})

describe('FilterField — select', () => {
    const SELECT_DEF = def('select', {options: [{value: 'a', labelKey: 'First'}, {value: 'b', labelKey: 'Second'}]})

    it('offers the options and shows the chosen one', () => {
        const {wrapper} = mountField(SELECT_DEF, {f: 'b'})
        const select = wrapper.findComponent({name: 'VSelect'})
        expect(select.props('items')).toEqual([{value: 'a', title: 'First'}, {value: 'b', title: 'Second'}])
        expect(wrapper.find('.v-select__selection-text').text()).toBe('Second')
    })

    it.each([['a', 'a'], [null, undefined]])('choosing %s sets the filter to %s', (picked, value) => {
        const {wrapper, setFilter} = mountField(SELECT_DEF, {f: 'b'})
        wrapper.findComponent({name: 'VSelect'}).vm.$emit('update:modelValue', picked)
        expect(setFilter.mock.calls).toEqual([['f', value]])
    })
})

describe('FilterField — number', () => {
    const NUMBER_DEF = def('number', {suffixKey: 'Minutes', defaultValue: '30'})
    afterEach(() => { vi.useRealTimers() })

    it('shows the filter\'s number with its unit', () => {
        const {wrapper} = mountField(NUMBER_DEF, {f: '45'})
        const input = wrapper.find('input')
        expect(input.attributes('type')).toBe('number')
        expect((input.element as HTMLInputElement).value).toBe('45')
        expect(input.attributes('placeholder')).toBe('30')
        expect(wrapper.text()).toContain('Minutes')
    })

    it.each([['15', '15'], ['', undefined]])('typing "%s" sets the filter to %s', async (typed, value) => {
        vi.useFakeTimers()
        const {wrapper, setFilter} = mountField(NUMBER_DEF, {f: '45'})
        await wrapper.find('input').setValue(typed)
        vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS)
        expect(setFilter).toHaveBeenLastCalledWith('f', value)
    })
})

describe('FilterField — toggle', () => {
    it.each([['1', true], [undefined, false]])('is on for %s: %s', (value, on) => {
        const {wrapper} = mountField(def('toggle'), value ? {f: value} : {})
        expect((wrapper.find('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(on)
    })

    it.each([[undefined, true, '1'], ['1', false, undefined]])('switching from %s to %s sets %s', async (from, to, value) => {
        const {wrapper, setFilter} = mountField(def('toggle'), from ? {f: from} : {})
        await wrapper.find('input[type="checkbox"]').setValue(to)
        expect(setFilter.mock.calls).toEqual([['f', value]])
    })
})

describe('FilterField — half star rating', () => {
    it('shows the rating and offers to clear it only when there is one', async () => {
        const rated = mountField(def('rating-half'), {f: '3.5'})
        expect(rated.wrapper.findComponent(VRating).props('modelValue')).toBe(3.5)
        await rated.wrapper.get('[aria-label="Clear"]').trigger('click')
        expect(rated.clearFilter.mock.calls).toEqual([['f']])

        const none = mountField(def('rating-half'))
        expect(none.wrapper.findComponent(VRating).props('modelValue')).toBe(0)
        expect(none.wrapper.find('[aria-label="Clear"]').exists()).toBe(false)
    })

    it.each([[2.5, '2.5'], [0, undefined]])('%s stars sets the filter to %s', (stars, value) => {
        const {wrapper, setFilter} = mountField(def('rating-half'), {f: '4'})
        wrapper.findComponent(VRating).vm.$emit('update:modelValue', stars)
        expect(setFilter.mock.calls).toEqual([['f', value]])
    })
})

describe.each([
    ['number-range', 'number', '2', '9', '3'],
    ['date-range', 'date', '2026-01-02', '2026-03-04', '2026-02-05'],
])('FilterField — %s', (type, inputType, from, to, typed) => {
    afterEach(() => { vi.useRealTimers() })
    const inputs = (w: any) => w.findAll('input')

    it('shows both ends of the range', () => {
        const {wrapper} = mountField(def(type), {f: `${from}~${to}`})
        expect(inputs(wrapper).map((i: any) => i.attributes('type'))).toEqual([inputType, inputType])
        expect(inputs(wrapper).map((i: any) => i.element.value)).toEqual([from, to])
        expect(wrapper.text()).toContain('Label ≥')
        expect(wrapper.text()).toContain('Label ≤')
    })

    it.each([0, 1])('changing end %s keeps the other one', async (end) => {
        vi.useFakeTimers()
        const {wrapper, setFilter} = mountField(def(type), {f: `${from}~${to}`})
        await inputs(wrapper)[end]!.setValue(typed)
        vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS)
        expect(setFilter).toHaveBeenLastCalledWith('f', end === 0 ? {gte: typed, lte: to} : {gte: from, lte: typed})
    })

    it('emptying one end of a range with only that end leaves neither', async () => {
        vi.useFakeTimers()
        const {wrapper, setFilter} = mountField(def(type), {f: `${from}~`})
        await inputs(wrapper)[0]!.setValue('')
        vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS)
        expect(setFilter).toHaveBeenLastCalledWith('f', {gte: null, lte: null})
    })
})

describe('FilterField — the rest', () => {
    afterEach(() => { vi.useRealTimers() })

    it('draws nothing for a hidden filter', () => {
        const {wrapper} = mountField(def('text', {hidden: true}))
        expect(wrapper.find('input').exists()).toBe(false)
        expect(wrapper.text()).toBe('')
    })

    it('has less room around it when compact', () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const classes = (compact: boolean) => mount(FilterField, {
            props: {def: def('toggle'), getFilter: () => undefined, setFilter: vi.fn(), clearFilter: vi.fn(), compact},
            global: {plugins: [i18n]},
        }).classes()
        expect(classes(true)).toContain('mt-1')
        expect(classes(true)).not.toContain('px-4')
        expect(classes(false)).toContain('px-4')
        expect(classes(false)).not.toContain('mt-1')
    })

    it('drops text still waiting when it goes away', async () => {
        vi.useFakeTimers()
        const {wrapper, setFilter} = mountField(def('text'))
        await wrapper.find('input').setValue('ama')
        wrapper.unmount()
        vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS)
        expect(setFilter).not.toHaveBeenCalled()
    })
})
