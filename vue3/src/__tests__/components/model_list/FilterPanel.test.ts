import {describe, it, expect, vi} from 'vitest'
import {SEARCH_DEBOUNCE_MS} from '@/utils/utils'
import {mount} from '@vue/test-utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'
import {h, reactive, nextTick} from 'vue'
import FilterPanel from '@/components/model_list/FilterPanel.vue'
import type {FilterDef} from '@/composables/modellist/types'

const ModelSelectStub = {
    name: 'ModelSelect',
    props: ['model', 'modelValue', 'mode'],
    emits: ['update:modelValue'],
    render() { return h('div', {class: 'model-select-stub'}) },
}

const TriStateToggleStub = {
    name: 'TriStateToggle',
    props: ['modelValue'],
    emits: ['update:modelValue'],
    render() { return h('div', {class: 'tristate-stub'}) },
}

function mountPanel(defs: FilterDef[], filterValues: Record<string, string> = {}, extraProps: Record<string, any> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})

    const grouped = new Map<string, FilterDef[]>()
    grouped.set('', defs)

    return mount(FilterPanel, {
        props: {
            groupedFilterDefs: grouped,
            getFilter: (key: string) => filterValues[key],
            setFilter: vi.fn(),
            clearFilter: vi.fn(),
            clearAllFilters: vi.fn(),
            activeFilterCount: Object.keys(filterValues).length,
            ...extraProps,
        },
        global: {
            plugins: [i18n],
            stubs: {
                ModelSelect: ModelSelectStub,
                TriStateToggle: TriStateToggleStub,
                CollapsibleSection: {template: '<div><slot /></div>'},
            },
        },
    })
}

describe('FilterPanel', () => {
    describe('existing types still render', () => {
        it('renders tristate via TriStateToggle', () => {
            const wrapper = mountPanel([{key: 'on_hand', labelKey: 'OnHand', type: 'tristate'}])
            expect(wrapper.find('.tristate-stub').exists()).toBe(true)
        })

        it('renders model-select via ModelSelect', () => {
            const wrapper = mountPanel([
                {key: 'created_by', labelKey: 'CreatedBy', type: 'model-select', modelName: 'User' as any},
            ])
            expect(wrapper.find('.model-select-stub').exists()).toBe(true)
        })
    })

    describe('new types', () => {
        it('renders number-range as two number inputs', () => {
            const wrapper = mountPanel(
                [{key: 'rating', labelKey: 'Rating', type: 'number-range'}],
                {rating: '3~5'},
            )
            const numberInputs = wrapper.findAll('input[type="number"]')
            expect(numberInputs.length).toBe(2)
        })

        it('renders date-range as two date inputs', () => {
            const wrapper = mountPanel(
                [{key: 'cookedon', labelKey: 'CookedOn', type: 'date-range'}],
                {cookedon: '2025-01-01~2025-12-31'},
            )
            const dateInputs = wrapper.findAll('input[type="date"]')
            expect(dateInputs.length).toBe(2)
        })
    })
})

// a filter store that behaves like the page's: undefined removes the filter
function makeStore(initial: Record<string, string> = {}) {
    const values = reactive<Record<string, string>>({...initial})
    return {
        values,
        getFilter: (key: string) => values[key],
        setFilter: vi.fn((key: string, value: any) => {
            if (value === undefined) delete values[key]
            else if (Array.isArray(value)) values[key] = value.join(',')
            else values[key] = typeof value === 'object' ? `${value.gte ?? ''}~${value.lte ?? ''}` : value
        }),
        clearFilter: vi.fn((key: string) => { delete values[key] }),
    }
}

describe('FilterPanel values', () => {
    const inputs = (w: any, type: string) => w.findAll(`input[type="${type}"]`)
    const values = (w: any, type: string) => inputs(w, type).map((i: any) => i.element.value)

    it('puts each side of a number range in its own input and keeps the other side on edit', async () => {
        vi.useFakeTimers()
        const store = makeStore({rating: '3~5'})
        const w = mountPanel([{key: 'rating', labelKey: 'Rating', type: 'number-range'}], {}, store)

        expect(values(w, 'number')).toEqual(['3', '5'])
        await inputs(w, 'number')[1].setValue('4')
        // a field may wait for a pause in the typing before it writes
        await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)
        expect(store.values).toEqual({rating: '3~4'})
        w.unmount()
        vi.useRealTimers()
    })

    it('does the same for a date range', async () => {
        const store = makeStore({cookedon: '2025-01-02~2025-11-30'})
        const w = mountPanel([{key: 'cookedon', labelKey: 'CookedOn', type: 'date-range'}], {}, store)

        expect(values(w, 'date')).toEqual(['2025-01-02', '2025-11-30'])
        await inputs(w, 'date')[0].setValue('2025-02-03')
        expect(store.setFilter).toHaveBeenLastCalledWith('cookedon', {gte: '2025-02-03', lte: '2025-11-30'})
        w.unmount()
    })

    it('hands a tag select the numeric ids of the filter and stores what is picked as numbers', async () => {
        const store = makeStore({keywords: '1,x,3'})
        const w = mountPanel([{key: 'keywords', labelKey: 'Keywords', type: 'tag-select', modelName: 'Keyword' as any}], {}, store)
        const select = w.findComponent(ModelSelectStub)

        expect(select.props('modelValue')).toEqual([1, 3])
        expect(select.props('model')).toBe('Keyword')
        select.vm.$emit('update:modelValue', [4, '5'])
        await nextTick()
        expect(store.setFilter).toHaveBeenLastCalledWith('keywords', [4, 5])

        select.vm.$emit('update:modelValue', [])
        await nextTick()
        expect(store.values).toEqual({})
        expect(select.props('modelValue')).toEqual([])
        w.unmount()
    })

    it('hands a model select the id as a number and stores the picked id as text', async () => {
        const store = makeStore({created_by: '7'})
        const w = mountPanel([{key: 'created_by', labelKey: 'CreatedBy', type: 'model-select', modelName: 'User' as any}], {}, store)
        const select = w.findComponent(ModelSelectStub)

        expect(select.props('modelValue')).toBe(7)
        select.vm.$emit('update:modelValue', 9)
        await nextTick()
        expect(store.setFilter).toHaveBeenLastCalledWith('created_by', '9')
        w.unmount()
    })

    it('binds a tristate to its filter', async () => {
        const store = makeStore({on_hand: '0'})
        const w = mountPanel([{key: 'on_hand', labelKey: 'OnHand', type: 'tristate'}], {}, store)
        const toggle = w.findComponent(TriStateToggleStub)

        expect(toggle.props('modelValue')).toBe('0')
        toggle.vm.$emit('update:modelValue', '1')
        await nextTick()
        expect(store.values).toEqual({on_hand: '1'})
        w.unmount()
    })

    it('renders a tag group with its four keys and writes through the panel store', async () => {
        const keys: [string, string, string, string] = ['keywords', 'keywordsAnd', 'keywordsOrNot', 'keywordsAndNot']
        const store = makeStore({keywords: '8'})
        const w = mountPanel([{key: '_g', labelKey: 'Keywords', type: 'tag-group', modelName: 'Keyword' as any, variantKeys: keys}], {}, store)
        const group = w.findComponent({name: 'RecipeTagFilterGroup'})

        expect(group.props('keys')).toEqual(keys)
        expect(group.props('modelName')).toBe('Keyword')
        expect(group.props('showToggles')).toBe(true)
        expect(group.props('expandable')).toBe(true)
        const select = w.findAllComponents(ModelSelectStub)[0]
        expect(select.props('modelValue')).toEqual([8])
        select.vm.$emit('update:modelValue', [9])
        await nextTick()
        expect(store.values).toEqual({keywords: '9'})

        select.vm.$emit('update:modelValue', [])
        await nextTick()
        expect(store.clearFilter).toHaveBeenLastCalledWith('keywords')
        expect(store.values).toEqual({})
        w.unmount()
    })

    it('does not render a hidden filter', () => {
        const w = mountPanel([
            {key: 'a', labelKey: 'A', type: 'tristate'},
            {key: 'b', labelKey: 'B', type: 'tag-select', modelName: 'Keyword' as any, hidden: true},
        ])
        expect(w.findAll('.tristate-stub')).toHaveLength(1)
        expect(w.findAll('.model-select-stub')).toHaveLength(0)
        w.unmount()
    })

    it('offers Clear only while a filter is active, and Clear clears all', async () => {
        const defs: FilterDef[] = [{key: 'on_hand', labelKey: 'OnHand', type: 'tristate'}]
        const idle = mountPanel(defs)
        expect(idle.findAll('button').filter(b => b.text() === 'Clear')).toHaveLength(0)
        idle.unmount()

        const clearAllFilters = vi.fn()
        const w = mountPanel(defs, {on_hand: '1'}, {clearAllFilters})
        await w.findAll('button').find(b => b.text() === 'Clear')!.trigger('click')
        expect(clearAllFilters).toHaveBeenCalledTimes(1)
        w.unmount()
    })
})
