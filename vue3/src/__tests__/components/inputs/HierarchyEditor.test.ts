/**
 * Regression coverage for HierarchyEditor.
 *
 * Smoke test: mounts with a valid model + editingObj v-model, stubs
 * the three Hierarchy child components so we're testing the editor's
 * top-level wiring (useHierarchyTree integration, generic model lookup)
 * rather than rendering a full tree.
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {ref} from 'vue'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'

// HierarchyEditor → HelpView → @/i18n.ts → virtual:locale-coverage,
// which is provided by a Vite plugin not loaded in the vitest env. Short-
// circuit by mocking @/i18n so the virtual module is never reached.
vi.mock('@/i18n', () => ({
    SUPPORT_LOCALES: [{code: 'en', label: 'English'}],
    resolveLocale: (c: string) => c,
    localeCoverage: {en: 100},
    LOCALE_MIN_COVERAGE: 0,
}))

// jsdom is narrower than Vuetify's mobile breakpoint, which would render the bottom sheet
// instead of the desktop tree + side drawer these tests drive.
vi.mock('vuetify', async (imp) => ({...(await imp<any>()), useDisplay: () => ({mobile: ref(false)})}))

vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: vi.fn()}),
}))
vi.mock('@vueuse/core', async (imp) => ({...(await imp<any>()), useStorage: (_k: string, d: any) => ref(d)}))
vi.mock('@vueuse/router', () => ({useRouteQuery: (_k: string, d: any) => ref(d)}))
vi.mock('@/openapi', async (imp) => ({...(await imp<any>()), ApiApi: class { constructor() { return apiMock } }}))
vi.mock('@/stores/MessageStore', () => ({
    useMessageStore: () => ({addError: vi.fn(), addPreparedMessage: vi.fn()}),
    ErrorMessageType: {FETCH_ERROR: 'FETCH_ERROR', UPDATE_ERROR: 'UPDATE_ERROR', CREATE_ERROR: 'CREATE_ERROR', DELETE_ERROR: 'DELETE_ERROR'},
    PreparedMessage: {UPDATE_SUCCESS: 'UPDATE_SUCCESS', MOVE_SUCCESS: 'MOVE_SUCCESS'},
}))

import HierarchyEditor from '@/components/inputs/HierarchyEditor.vue'

function mountEditor() {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(HierarchyEditor, {
        props: {
            model: 'Food' as any,
            modelValue: {id: 1, name: 'Butter'} as any,
        } as any,
        global: {
            plugins: [createPinia(), i18n],
            stubs: {
                // The real drawer needs a v-layout ancestor, which this isolated mount doesn't have.
                VNavigationDrawer: {template: '<div class="stub-drawer"><slot/></div>'},
                HierarchyTree: {name: 'HierarchyTree', emits: ['select'], template: '<div class="stub-tree"/>'},
                HierarchyDrillDown: {template: '<div class="stub-drilldown"/>'},
                HierarchyControls: {emits: ['add-child', 'set-parent', 'merge', 'remove-parent'], template: '<div class="stub-controls"/>'},
                HierarchyMovePrompt: {name: 'HierarchyMovePrompt', props: ['movingItem', 'targetItem', 'operating'], emits: ['move', 'makeRoot', 'manage'], template: '<div class="stub-move-prompt"/>'},
            },
        },
    })
}

describe('HierarchyEditor', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiFoodList = vi.fn().mockResolvedValue({results: [], count: 0})
        apiMock.apiFoodRetrieve.mockResolvedValue({id: 1, name: 'Butter'})
    })

    // a closed side drawer waits just outside the container it is in; in a dialog that is a few pixels inside the screen, so it is hidden
    it('hides its side drawer while it is closed, and shows it once a row has been chosen', async () => {
        const wrapper = mountEditor()
        const drawer = () => wrapper.get('.stub-drawer')
        expect(drawer().classes()).toContain('hierarchy-panel--closed')

        ;(wrapper.vm as any).panelOpen = true
        await wrapper.vm.$nextTick()

        expect(drawer().classes()).not.toContain('hierarchy-panel--closed')
    })

    it('renders at least one of the hierarchy child stubs', () => {
        const w = mountEditor()
        const hasStub = w.find('.stub-tree').exists()
            || w.find('.stub-drilldown').exists()
            || w.find('.stub-controls').exists()
        expect(hasStub).toBe(true)
        // on a desktop: the tree, not the drill-down, and no panel content until a row is chosen
        expect(w.find('.stub-tree').exists()).toBe(true)
        expect(w.find('.stub-drilldown').exists()).toBe(false)
        expect(w.find('.stub-controls').exists()).toBe(false)
    })

    // Move opens this tab for the item being moved (id 1, Butter). Clicking the destination row
    // used to open controls for the CLICKED row, so saving a parent re-parented the destination.
    describe('moving the item being edited', () => {
        const dairy = {id: 5, name: 'Dairy', parent: null}

        async function clickRow(w: ReturnType<typeof mountEditor>, item: any) {
            w.findComponent({name: 'HierarchyTree'}).vm.$emit('select', {id: item.id, name: item.name, data: item})
            await flushPromises()
        }

        beforeEach(() => {
            apiMock.apiFoodMoveUpdate = vi.fn().mockResolvedValue({id: 1, name: 'Butter'})
        })

        it('offers to move the edited item under the clicked row instead of managing the clicked row', async () => {
            const w = mountEditor()
            await clickRow(w, dairy)

            expect(w.find('.stub-move-prompt').exists()).toBe(true)
            expect(w.find('.stub-controls').exists()).toBe(false)
        })

        it('moves the edited item, not the clicked row, when the move is confirmed', async () => {
            const w = mountEditor()
            await clickRow(w, dairy)

            w.findComponent({name: 'HierarchyMovePrompt'}).vm.$emit('move')
            await flushPromises()

            expect(apiMock.apiFoodMoveUpdate).toHaveBeenCalledTimes(1)
            expect(apiMock.apiFoodMoveUpdate.mock.calls[0][0]).toMatchObject({id: 1, parent: 5})
        })

        // The move is already saved server-side, so touching the edited object would flag the
        // editor "unsaved" and arm the leave-page confirmation for a change that is persisted.
        it('does not flag the edited object as changed after a successful move', async () => {
            const w = mountEditor()
            await clickRow(w, dairy)

            w.findComponent({name: 'HierarchyMovePrompt'}).vm.$emit('move')
            await flushPromises()

            expect(apiMock.apiFoodMoveUpdate).toHaveBeenCalledTimes(1)
            expect(w.emitted('update:modelValue')).toBeUndefined()
        })

        it('offers the next move from the parent the first move put the item under', async () => {
            const w = mountEditor()
            await clickRow(w, dairy)
            w.findComponent({name: 'HierarchyMovePrompt'}).vm.$emit('move')
            await flushPromises()

            await clickRow(w, {id: 7, name: 'Cheese', parent: null})

            expect(w.findComponent({name: 'HierarchyMovePrompt'}).props('movingItem')).toMatchObject({id: 1, parent: 5})
        })

        it('removes the edited item\'s parent when "make root" is chosen', async () => {
            const w = mountEditor()
            await clickRow(w, dairy)

            w.findComponent({name: 'HierarchyMovePrompt'}).vm.$emit('makeRoot')
            await flushPromises()

            expect(apiMock.apiFoodMoveUpdate.mock.calls[0][0]).toMatchObject({id: 1, parent: 0})
        })

        it('shows the controls for the clicked row after choosing to manage it instead', async () => {
            const w = mountEditor()
            await clickRow(w, dairy)

            w.findComponent({name: 'HierarchyMovePrompt'}).vm.$emit('manage')
            await flushPromises()

            expect(w.find('.stub-controls').exists()).toBe(true)
            expect(w.find('.stub-move-prompt').exists()).toBe(false)
        })

        it('keeps the manage controls when the clicked row is the edited item itself', async () => {
            const w = mountEditor()
            await clickRow(w, {id: 1, name: 'Butter', parent: null})

            expect(w.find('.stub-controls').exists()).toBe(true)
            expect(w.find('.stub-move-prompt').exists()).toBe(false)
        })
    })
})

describe('HierarchyEditor search and parent actions', () => {
    const dairy = {id: 5, name: 'Dairy', parent: null}
    const brie = {id: 9, name: 'Brie', parent: 5}
    let w: ReturnType<typeof mountEditor>

    beforeEach(() => {
        vi.useFakeTimers()
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiFoodList = vi.fn().mockImplementation(({query, root}: any) => Promise.resolve(query ? {results: [brie]} : {results: root === 0 ? [dairy] : root === 5 ? [brie] : []}))
        apiMock.apiFoodRetrieve.mockImplementation(({id}: any) => Promise.resolve(id === 9 ? brie : id === 5 ? dairy : {id: 1, name: 'Butter'}))
        apiMock.apiFoodMoveUpdate = vi.fn().mockResolvedValue({})
        apiMock.apiFoodMergeUpdate = vi.fn().mockResolvedValue({})
    })
    afterEach(() => {
        w.unmount()
        vi.useRealTimers()
    })

    async function mounted() {
        w = mountEditor()
        await flushPromises()
    }
    async function search(text: string) {
        await w.get('input').setValue(text)
        await vi.advanceTimersByTimeAsync(300)
        await flushPromises()
    }
    const results = () => w.findAll('.v-list-item').map(r => [r.find('.v-list-item-title').text(), r.find('.v-list-item-subtitle').exists() ? r.find('.v-list-item-subtitle').text() : ''])
    const queries = () => apiMock.apiFoodList.mock.calls.map((c: any[]) => c[0].query).filter(Boolean)

    it('searches from the second letter on and lists each match under its parent\'s name', async () => {
        await mounted()

        await search('b')
        expect(queries()).toEqual([])

        await search('br')
        expect(queries()).toEqual(['br'])
        expect(results()).toEqual([['Brie', 'Dairy']])
        expect(w.get('.v-list-subheader').text()).toBe('1 results')
    })

    it('clears the search and selects the match that was clicked', async () => {
        await mounted()
        await search('br')

        await w.get('.v-list-item').trigger('click')
        await flushPromises()

        expect((w.get('input').element as HTMLInputElement).value).toBe('')
        expect(results()).toEqual([])
        expect(w.findComponent({name: 'HierarchyMovePrompt'}).props('targetItem')).toMatchObject({id: 9})
    })

    /** the edited item's own row has the manage controls straight away */
    async function controlsOf(item: {id: number, name: string, parent: number | null}) {
        await mounted()
        w.findComponent({name: 'HierarchyTree'}).vm.$emit('select', {id: item.id, name: item.name, data: item})
        await flushPromises()
    }
    async function act(event: string, ...args: unknown[]) {
        ;(w.findComponent('.stub-controls') as any).vm.$emit(event, ...args)
        await flushPromises()
    }
    const edited = {id: 1, name: 'Butter', parent: 5}
    const moves = () => apiMock.apiFoodMoveUpdate.mock.calls.map((c: any[]) => [c[0].id, c[0].parent])

    it('puts an added child under the selected item', async () => {
        await controlsOf(edited)

        await act('add-child', {id: 30, name: 'Ghee', parent: null})

        expect(moves()).toEqual([[30, 1]])
    })

    it('puts the selected item under the parent that is set', async () => {
        await controlsOf(edited)

        await act('set-parent', {id: 40, name: 'Fat', parent: null})

        expect(moves()).toEqual([[1, 40]])
    })

    it('makes the selected item a root item when its parent is removed', async () => {
        await controlsOf(edited)

        await act('remove-parent')

        expect(moves()).toEqual([[1, 0]])
    })

    it('merges the selected item into the chosen one, and closes its panel', async () => {
        await controlsOf(edited)

        await act('merge', {id: 50, name: 'Margarine', parent: null})

        expect(apiMock.apiFoodMergeUpdate.mock.calls).toEqual([[expect.objectContaining({id: 1, target: 50})]])
        expect(apiMock.apiFoodMoveUpdate).not.toHaveBeenCalled()
        expect(w.find('.stub-controls').exists()).toBe(false)
    })
})

describe('HierarchyEditor model', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiFoodList = vi.fn().mockResolvedValue({results: [], count: 0})
        apiMock.apiFoodRetrieve.mockResolvedValue({id: 1, name: 'Butter'})
    })

    it('is given the translate function, as every other caller gives it', () => {
        const wrapper = mountEditor()

        expect(typeof (wrapper.vm as any).genericModel.t).toBe('function')
    })
})
