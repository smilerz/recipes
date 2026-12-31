import {describe, it, expect, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'
import {h, ref, nextTick} from 'vue'

const ModelSelectStub = {
    name: 'ModelSelect',
    props: ['model', 'modelValue', 'mode'],
    emits: ['update:modelValue'],
    render() {
        return h('div', {class: 'model-select-stub', 'data-model-value': JSON.stringify((this as any).modelValue)})
    },
}

import RecipeTagFilterGroup from '@/components/search/RecipeTagFilterGroup.vue'

const KEYS = ['keywords', 'keywordsAnd', 'keywordsOrNot', 'keywordsAndNot'] as const

function mountWidget(initialState: Partial<Record<string, string>> = {}, extraProps: Record<string, any> = {}) {
    const state = ref<Record<string, string | undefined>>({...initialState})
    const getFilter = (key: string) => state.value[key]
    const setFilter = vi.fn((key: string, value: any) => {
        if (value === undefined || value === null) {
            delete state.value[key]
        } else if (Array.isArray(value)) {
            if (value.length === 0) delete state.value[key]
            else state.value[key] = value.map(String).join(',')
        } else {
            state.value[key] = String(value)
        }
    })
    const clearFilter = vi.fn((key: string) => { delete state.value[key] })

    const i18n = createI18n({
        legacy: false, locale: 'en',
        messages: {en: { Keywords: 'Keywords', with: 'With', without: 'Without', any: 'any', all: 'all' }},
        missingWarn: false, fallbackWarn: false,
    })

    const wrapper = mount(RecipeTagFilterGroup, {
        props: {
            label: 'Keywords',
            modelName: 'Keyword',
            keys: [...KEYS],
            getFilter,
            setFilter,
            clearFilter,
            ...extraProps,
        },
        global: {
            plugins: [i18n],
            stubs: {ModelSelect: ModelSelectStub},
        },
    })

    return {wrapper, state, setFilter, clearFilter}
}

describe('RecipeTagFilterGroup', () => {
    describe('default state', () => {
        it('renders 2 selects and 2 any/all toggles', () => {
            const {wrapper} = mountWidget()
            expect(wrapper.findAllComponents(ModelSelectStub).length).toBe(2)
            expect(wrapper.findAll('.v-btn-toggle').length).toBe(2)
        })

        it('defaults to any mode, writes to keys[0] and keys[2]', async () => {
            const {wrapper, setFilter} = mountWidget()
            const selects = wrapper.findAllComponents(ModelSelectStub)
            await selects[0].vm.$emit('update:modelValue', [1, 2])
            expect(setFilter).toHaveBeenCalledWith('keywords', [1, 2])
            await selects[1].vm.$emit('update:modelValue', [3])
            expect(setFilter).toHaveBeenCalledWith('keywordsOrNot', [3])
        })

        it('shows + button', () => {
            const {wrapper} = mountWidget()
            expect(wrapper.find('.fa-plus').exists()).toBe(true)
        })
    })

    describe('toggle', () => {
        it('toggling Row 1 any→all swaps backend keys, visual content unchanged', async () => {
            const {wrapper, state} = mountWidget({keywords: '1,2'})
            const toggles = wrapper.findAll('.v-btn-toggle')
            const allBtn = toggles[0].findAll('.v-btn')[1]
            await allBtn.trigger('click')
            await nextTick()
            // Values moved from keys[0] to keys[1]
            expect(state.value.keywordsAnd).toBe('1,2')
            expect(state.value.keywords).toBeUndefined()
            // Row 1 still shows [1,2]
            const selects = wrapper.findAllComponents(ModelSelectStub)
            expect(selects[0].props('modelValue')).toEqual([1, 2])
        })

        it('toggle round-trip preserves data', async () => {
            const {wrapper, state} = mountWidget({keywords: '1,2'})
            const toggles = wrapper.findAll('.v-btn-toggle')
            const allBtn = toggles[0].findAll('.v-btn')[1]
            const anyBtn = toggles[0].findAll('.v-btn')[0]
            await allBtn.trigger('click')
            await nextTick()
            await anyBtn.trigger('click')
            await nextTick()
            expect(state.value.keywords).toBe('1,2')
            expect(state.value.keywordsAnd).toBeUndefined()
        })

        it('toggle with expansion preserves both rows', async () => {
            const {wrapper, state} = mountWidget({keywords: '1,2', keywordsAnd: '5,6'})
            // Auto-expanded because keywordsAnd has data
            expect(wrapper.findAllComponents(ModelSelectStub).length).toBe(4)
            const toggles = wrapper.findAll('.v-btn-toggle')
            const allBtn = toggles[0].findAll('.v-btn')[1]
            await allBtn.trigger('click')
            await nextTick()
            // Swap: keys[0] gets old keys[1] data, keys[1] gets old keys[0] data
            expect(state.value.keywords).toBe('5,6')
            expect(state.value.keywordsAnd).toBe('1,2')
        })
    })

    describe('expansion', () => {
        it('auto-corrects mode when only secondary key has data (no expansion needed)', () => {
            const {wrapper} = mountWidget({keywordsAnd: '5,6'})
            // Mode corrects to 'all', Row 1 reads keys[1] = [5,6]. No expansion.
            expect(wrapper.findAllComponents(ModelSelectStub).length).toBe(2)
            expect(wrapper.findAllComponents(ModelSelectStub)[0].props('modelValue')).toEqual([5, 6])
        })

        it('auto-expands when both include keys have data', () => {
            const {wrapper} = mountWidget({keywords: '1', keywordsAnd: '5,6'})
            expect(wrapper.findAllComponents(ModelSelectStub).length).toBe(4)
        })

        it('all 4 keys populate correctly when loaded', () => {
            const {wrapper} = mountWidget({
                keywords: '1', keywordsAnd: '2', keywordsOrNot: '3', keywordsAndNot: '4',
            })
            const selects = wrapper.findAllComponents(ModelSelectStub)
            expect(selects).toHaveLength(4)
            // row order: with (any), without (any), with (all), without (all)
            expect(selects.map(s => s.props('modelValue'))).toEqual([[1], [3], [2], [4]])
            expect(wrapper.get('.v-badge__badge').text()).toBe('4')
        })

        it('Row 1 and Row 3 write to different keys', async () => {
            const {wrapper, setFilter} = mountWidget({keywords: '1', keywordsAnd: '10'})
            // Both keys have data → expanded. Row 1 = any (keys[0]), Row 3 = all (keys[1])
            const selects = wrapper.findAllComponents(ModelSelectStub)
            expect(selects.length).toBe(4)
            await selects[0].vm.$emit('update:modelValue', [7, 8])
            expect(setFilter).toHaveBeenCalledWith('keywords', [7, 8])
            await selects[2].vm.$emit('update:modelValue', [11])
            expect(setFilter).toHaveBeenLastCalledWith('keywordsAnd', [11])
        })
    })

    describe('saved search loading', () => {
        it('auto-corrects mode when only keys[1] has data', async () => {
            const {wrapper} = mountWidget({keywordsAnd: '5,6'})
            await nextTick()
            // Row 1 should be in "all" mode, showing [5,6]
            const selects = wrapper.findAllComponents(ModelSelectStub)
            expect(selects[0].props('modelValue')).toEqual([5, 6])
        })
    })

    describe('collapse', () => {
        it('collapses silently when secondary rows are empty', async () => {
            const {wrapper} = mountWidget({keywords: '1,2'})
            // Expand
            await wrapper.find('.fa-plus').trigger('click')
            expect(wrapper.findAllComponents(ModelSelectStub).length).toBe(4)
            // Collapse (secondary rows empty)
            await wrapper.find('.fa-minus').trigger('click')
            expect(wrapper.findAllComponents(ModelSelectStub).length).toBe(2)
        })

        it('asks for confirmation (not window.confirm) before collapsing when secondary rows have data', async () => {
            const confirmSpy = vi.spyOn(window, 'confirm')
            // keywordsAnd (row3, includeMode='any' default) is a secondary/expanded-only row —
            // populating it auto-expands the widget (existing watch) and is what should trigger
            // the confirm on collapse.
            const {wrapper, clearFilter} = mountWidget({keywords: '1,2', keywordsAnd: '3'})

            const openMock = vi.fn().mockResolvedValue(false)
            ;(wrapper.vm as any).confirmDialogRef = {open: openMock}
            await (wrapper.vm as any).onCollapse()

            expect(openMock).toHaveBeenCalled()
            expect(confirmSpy).not.toHaveBeenCalled()
            expect(clearFilter).not.toHaveBeenCalled()
            confirmSpy.mockRestore()
        })

        it('clears the secondary rows and collapses once the user confirms', async () => {
            const {wrapper, clearFilter} = mountWidget({keywords: '1,2', keywordsAnd: '3'})

            const openMock = vi.fn().mockResolvedValue(true)
            ;(wrapper.vm as any).confirmDialogRef = {open: openMock}
            await (wrapper.vm as any).onCollapse()

            expect(openMock).toHaveBeenCalled()
            expect(clearFilter).toHaveBeenCalledWith('keywordsAnd')
        })
    })

    describe('badge', () => {
        it('shows total count across all visible rows', () => {
            const {wrapper} = mountWidget({keywords: '1,2', keywordsOrNot: '3'})
            const badge = wrapper.find('.v-badge')
            expect(badge.text()).toContain('3')
            expect(wrapper.get('.v-badge__badge').text()).toBe('3')
        })
    })
})

describe('RecipeTagFilterGroup rows in both layouts', () => {
    for (const compact of [false, true]) {
        const layout = compact ? 'compact' : 'wide'

        it(`writes each of the four rows to its own key and clears an emptied one (${layout})`, async () => {
            const {wrapper, state} = mountWidget({keywords: '1', keywordsAnd: '2', keywordsOrNot: '3', keywordsAndNot: '4'}, {compact})
            const selects = wrapper.findAllComponents(ModelSelectStub)

            for (const [i, id] of [[0, 11], [1, 12], [2, 13], [3, 14]]) selects[i].vm.$emit('update:modelValue', [id])
            await nextTick()
            expect(state.value).toEqual({keywords: '11', keywordsOrNot: '12', keywordsAnd: '13', keywordsAndNot: '14'})

            selects[2].vm.$emit('update:modelValue', [])
            selects[3].vm.$emit('update:modelValue', null)
            await nextTick()
            expect(state.value).toEqual({keywords: '11', keywordsOrNot: '12'})
            wrapper.unmount()
        })

        it(`moves both without-keys when the second row switches to all, and keeps what the rows show (${layout})`, async () => {
            const {wrapper, state} = mountWidget({keywords: '9', keywordsOrNot: '3', keywordsAndNot: '4'}, {compact})

            await wrapper.findAll('.v-btn-toggle')[1].findAll('.v-btn')[1].trigger('click')

            expect(state.value).toEqual({keywords: '9', keywordsAndNot: '3', keywordsOrNot: '4'})
            const selects = wrapper.findAllComponents(ModelSelectStub)
            expect([selects[1].props('modelValue'), selects[3].props('modelValue')]).toEqual([[3], [4]])
            wrapper.unmount()
        })
    }
})
