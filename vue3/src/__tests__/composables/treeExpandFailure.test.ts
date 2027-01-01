// @vitest-environment node
/** Expanding a node of either tree whose children cannot be read, or twice before they are there. */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {computed, ref} from 'vue'
import {createPinia, setActivePinia} from 'pinia'

vi.mock('vue-i18n', async () => ({...(await vi.importActual<any>('vue-i18n')), useI18n: () => ({t: (key: string) => key})}))
vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class {}}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({...(await importOriginal<any>()), useMessageStore: () => ({addError: vi.fn()})}))
vi.mock('@vueuse/core', async () => {
    const {ref} = await import('vue')
    return {useStorage: (_key: string, value: unknown) => ref(value)}
})
vi.mock('@vueuse/router', () => ({useRouteQuery: () => ({value: false})}))

import {useHierarchyTree} from '@/composables/hierarchy/useHierarchyTree'
import {useModelListTree} from '@/composables/modellist/useModelListTree'

const list = vi.fn()
const model = {model: {name: 'Food', isTree: true, listSettings: {treeEnabled: true}}, list}

beforeEach(() => {
    setActivePinia(createPinia())
    list.mockReset()
})

describe('useHierarchyTree expanding', () => {
    const tree = () => useHierarchyTree({model: computed(() => model as any), editingItem: computed(() => ({id: 1, name: 'A'}) as any)})

    it('does not count a node as open whose children could not be read, so one more press reads again', async () => {
        list.mockRejectedValueOnce(new Error('down')).mockResolvedValue({results: [], next: null})
        const t = tree()
        await t.toggleExpand(5)

        expect(t.expandedIds.value.has(5)).toBe(false)
        await t.toggleExpand(5)
        expect(list).toHaveBeenCalledTimes(2)
        expect(t.expandedIds.value.has(5)).toBe(true)
    })
})

describe('useModelListTree expanding', () => {
    it('reads the children once when pressed again before they are there', () => {
        const fetch = vi.fn().mockReturnValue(new Promise(() => {}))
        const t = useModelListTree(computed(() => model) as any, fetch, ref(true) as any)

        void t.toggleExpand(5)
        void t.toggleExpand(5)

        expect(fetch).toHaveBeenCalledTimes(1)
    })
})
