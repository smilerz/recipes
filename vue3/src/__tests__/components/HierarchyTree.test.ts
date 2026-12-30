import {describe, it, expect, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import * as components from 'vuetify/components'
import {createI18n} from 'vue-i18n'
import HierarchyTree from '@/components/hierarchy/HierarchyTree.vue'
import type {FlatTreeNode} from '@/composables/hierarchy/types'

function makeNode(id: number, name: string, depth: number, hasChildren = false, parent: number | null = null): FlatTreeNode {
    return {id, name, depth, hasChildren, parent, numchild: hasChildren ? 1 : 0, data: {id, name, parent} as any}
}

function mountTree(props: Partial<InstanceType<typeof HierarchyTree>['$props']> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})

    return mount(HierarchyTree, {
        props: {
            flatTree: [],
            selectedId: null,
            editingId: 1,
            expandedIds: new Set<number>(),
            loadingIds: new Set<number | string>(),
            ...props,
        },
        global: {plugins: [i18n]},
    })
}

describe('HierarchyTree', () => {
    it('renders tree rows for each node', () => {
        const wrapper = mountTree({
            flatTree: [makeNode(1, 'Root', 0, true), makeNode(10, 'Child', 1)],
        })
        const rows = wrapper.findAll('.tree-row')
        expect(rows).toHaveLength(2)
        expect(rows.map(r => r.get('.tree-name').text())).toEqual(['Root', 'Child'])
        // only a node with children gets something to open it with
        expect(rows.map(r => r.get('.tree-chevron').classes().includes('tree-chevron--leaf'))).toEqual([false, true])
    })

    it('applies editing class to the editing item', () => {
        const wrapper = mountTree({
            editingId: 1,
            flatTree: [makeNode(1, 'EditMe', 0), makeNode(2, 'Other', 0)],
        })
        const rows = wrapper.findAll('.tree-row')
        expect(rows[0].classes()).toContain('tree-row--editing')
        expect(rows[1].classes()).not.toContain('tree-row--editing')
    })

    it('applies selected class to the selected item', () => {
        const wrapper = mountTree({
            selectedId: 2,
            flatTree: [makeNode(1, 'A', 0), makeNode(2, 'B', 0)],
        })
        const rows = wrapper.findAll('.tree-row')
        expect(rows[0].classes()).not.toContain('tree-row--selected')
        expect(rows[1].classes()).toContain('tree-row--selected')
    })

    it('emits select when a row is clicked', async () => {
        const node = makeNode(5, 'Garlic', 0)
        const wrapper = mountTree({flatTree: [node]})

        await wrapper.find('.tree-row').trigger('click')
        expect(wrapper.emitted('select')).toBeTruthy()
        expect(wrapper.emitted('select')![0][0]).toEqual(node)
    })

    it('emits toggleExpand when chevron is clicked', async () => {
        const node = makeNode(5, 'Parent', 0, true)
        const wrapper = mountTree({flatTree: [node]})

        await wrapper.find('.tree-chevron').trigger('click')
        expect(wrapper.emitted('toggleExpand')).toBeTruthy()
        expect(wrapper.emitted('toggleExpand')![0][0]).toBe(5)
    })

    it('renders indentation spacers based on depth', () => {
        const wrapper = mountTree({
            flatTree: [makeNode(1, 'Root', 0), makeNode(10, 'Deep', 3)],
        })
        const rows = wrapper.findAll('.tree-row')
        expect(rows[0].findAll('.tree-indent')).toHaveLength(0)
        expect(rows[1].findAll('.tree-indent')).toHaveLength(3)
    })

    it('shows hint when tree is loaded but nothing selected', () => {
        const wrapper = mountTree({
            flatTree: [makeNode(1, 'A', 0)],
            selectedId: null,
        })
        expect(wrapper.find('.tree-hint').exists()).toBe(true)
    })

    it('hides hint when an item is selected', () => {
        const wrapper = mountTree({
            flatTree: [makeNode(1, 'A', 0)],
            selectedId: 1,
        })
        expect(wrapper.find('.tree-hint').exists()).toBe(false)
    })

    it('virtualizes a large tree, rendering far fewer DOM rows than total nodes', () => {
        const bigTree = Array.from({length: 500}, (_, i) => makeNode(i + 1, `Item ${i + 1}`, 0))
        const wrapper = mountTree({flatTree: bigTree})

        const rows = wrapper.findAll('.tree-row')
        expect(rows.length).toBeGreaterThan(0)
        expect(rows.length).toBeLessThan(bigTree.length)
    })

    // the tree of a new object, which has no id yet, has nothing it is the editor of
    it('mounts without a warning for an object that has no id yet', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

        const wrapper = mountTree({editingId: undefined, flatTree: [makeNode(1, 'Root', 0)]})

        expect(wrapper.findAll('.tree-row')).toHaveLength(1)
        expect(wrapper.find('.tree-row--editing').exists()).toBe(false)
        expect(warn.mock.calls.filter(c => String(c[0]).includes('Invalid prop'))).toEqual([])
        warn.mockRestore()
    })
})

