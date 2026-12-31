/**
 * The tree's name cell, clicked as the desktop table shows it.
 */
import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {computed, defineComponent, h, ref} from 'vue'
import {createPinia, setActivePinia} from 'pinia'

vi.mock('vue-i18n', async (importOriginal) => ({...(await importOriginal<any>()), useI18n: () => ({t: (k: string) => k})}))

import {useModelListTree} from '@/composables/modellist/useModelListTree'
import type {ModelItem} from '@/composables/modellist/types'

describe('useModelListTree name cell', () => {
    const fetchChildren = vi.fn()
    let wrapper: any
    let rowClicks: number

    beforeEach(() => {
        setActivePinia(createPinia())
        fetchChildren.mockReset()
        rowClicks = 0
    })
    afterEach(() => wrapper?.unmount())

    function mountRows(roots: ModelItem[], mobile = false) {
        const Rows = defineComponent({
            setup() {
                const model = computed(() => ({isTree: true, listSettings: {treeEnabled: true}} as any))
                const tree = useModelListTree(model, fetchChildren, ref(true) as any)
                return () => h('div', {onClick: () => rowClicks++}, tree.buildFlatList(roots).map(item =>
                    h('div', {class: 'row', key: item.id}, [tree.renderTreeCell(item, h('span', {class: 'name'}, item.name), ref(mobile), k => k)])))
            },
        })
        wrapper = mount(Rows)
    }

    const names = () => wrapper.findAll('.name').map((n: any) => n.text())
    const indents = () => wrapper.findAll('.row > div').map((d: any) => d.element.style.paddingLeft)

    it('gives a chevron only to a node with children, and expands and collapses it without selecting the row', async () => {
        fetchChildren.mockResolvedValue({results: [{id: 10, name: 'Child'}], hasMore: false})
        mountRows([{id: 1, name: 'Leaf', numchild: 0}, {id: 2, name: 'Parent', numchild: 1}])
        const chevrons = () => wrapper.findAll('button[aria-label="Toggle"]')
        expect(chevrons()).toHaveLength(1)
        expect(chevrons()[0].attributes('aria-expanded')).toBe('false')

        await chevrons()[0].trigger('click')
        await flushPromises()
        expect(names()).toEqual(['Leaf', 'Parent', 'Child'])
        expect(indents()).toEqual(['0px', '0px', '28px'])
        expect(chevrons()[0].attributes('aria-expanded')).toBe('true')

        await chevrons()[0].trigger('click')
        await flushPromises()
        expect(names()).toEqual(['Leaf', 'Parent'])
        expect(rowClicks).toBe(0)
    })

    it.each(['Enter', ' '])('expands from the chevron with the %j key', async (key) => {
        fetchChildren.mockResolvedValue({results: [{id: 10, name: 'Child'}], hasMore: false})
        mountRows([{id: 2, name: 'Parent', numchild: 1}])

        await wrapper.get('button[aria-label="Toggle"]').trigger('keydown', {key})
        await flushPromises()

        expect(names()).toEqual(['Parent', 'Child'])
    })

    it('shows no button while the children load', async () => {
        fetchChildren.mockReturnValue(new Promise(() => {}))
        mountRows([{id: 2, name: 'Parent', numchild: 1}])

        await wrapper.get('button[aria-label="Toggle"]').trigger('click')
        await flushPromises()

        expect(wrapper.findAll('button')).toHaveLength(0)
        expect(wrapper.find('.tree-expand-btn').exists()).toBe(true)
    })

    it('loads the next page from the Load More row, indented for a phone', async () => {
        fetchChildren
            .mockResolvedValueOnce({results: [{id: 10, name: 'a'}], hasMore: true})
            .mockResolvedValueOnce({results: [{id: 11, name: 'b'}], hasMore: false})
        mountRows([{id: 2, name: 'Parent', numchild: 2}], true)
        await wrapper.get('button[aria-label="Toggle"]').trigger('click')
        await flushPromises()
        expect(indents()).toEqual(['0px', '20px', '20px'])

        await wrapper.get('button[aria-label="Load_More"]').trigger('click')
        await flushPromises()

        expect(fetchChildren.mock.calls.at(-1)).toEqual([2, 2])
        expect(names()).toEqual(['Parent', 'a', 'b'])
        expect(wrapper.find('button[aria-label="Load_More"]').exists()).toBe(false)
        expect(rowClicks).toBe(0)
    })
})
