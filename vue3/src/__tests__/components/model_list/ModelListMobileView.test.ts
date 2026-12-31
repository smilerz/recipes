import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {computed, ref} from 'vue'

vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: vi.fn()}),
}))

vi.mock('@/composables/useTouchDetect', async () => {
    const {ref} = await import('vue')
    const hasTouchInput = ref(false)
    return {useTouchDetect: () => ({hasTouchInput})}
})

import {useTouchDetect} from '@/composables/useTouchDetect'
import {dispatchTouch} from '@/__tests__/touch-helpers'
import ModelListMobileView from '@/components/model_list/ModelListMobileView.vue'
import {MODEL_LIST_SETTINGS_KEY} from '@/composables/modellist/useModelListSettings'
import type {ModelItem} from '@/composables/modellist/types'

function mountView(props: Record<string, any> = {}, slots: Record<string, string> = {}) {
    const settings = {
        quickActionKeys: computed(() => []),
        mobileSubtitleKeys: computed(() => []),
        swipeEnabled: ref(false),
        swipeLeftKeys: computed(() => []),
        swipeRightKeys: computed(() => []),
        swipeHintDismissed: ref(false),
    } as any
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(ModelListMobileView, {
        slots,
        props: {
            items: [],
            itemsLength: 0,
            loading: false,
            page: 1,
            itemsPerPage: 10,
            selectMode: false,
            selectedItems: [],
            allColumns: [],
            actionDefs: [],
            groupedActionDefs: new Map(),
            getToggleState: () => false,
            treeActive: false,
            treeSuspended: false,
            expandedIds: new Set<number>(),
            loadingIds: new Set<number>(),
            toggleExpand: vi.fn(),
            settingsKey: 'food',
            labelField: 'name',
            ...(props as any),
        },
        global: {
            plugins: [createPinia(), i18n],
            provide: {[MODEL_LIST_SETTINGS_KEY as unknown as string]: settings},
            stubs: {ActionMenu: {template: '<div class="stub-action-menu"/>'}},
            components: {RouterLink: {template: '<a><slot/></a>'}},
        },
    })
}

describe('ModelListMobileView', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('mounts without error with empty items', () => {
        const w = mountView()
        expect(w.text()).toBe('No_Results')
        expect(w.find('.v-list').exists()).toBe(false)
        // the list's own loading bar is the primary one; the empty-state card has an idle loader of its own
        expect(w.findAllComponents({name: 'VProgressLinear'}).filter(bar => bar.props('color') === 'primary')).toHaveLength(0)
    })

    it('renders a v-list when items are provided', () => {
        const items: ModelItem[] = [
            {id: 1, name: 'Alpha'} as any,
            {id: 2, name: 'Beta'} as any,
        ]
        const w = mountView({items, itemsLength: 2})
        expect(w.find('.v-list').exists()).toBe(true)
    })

    it('renders the item name when labelField matches', () => {
        const items: ModelItem[] = [{id: 1, name: 'Butter'} as any]
        const w = mountView({items, itemsLength: 1})
        expect(w.text()).toContain('Butter')
    })

    it('shows a progress bar when loading=true', () => {
        const w = mountView({loading: true})
        expect(w.find('.v-progress-linear').exists()).toBe(true)
    })
})

describe('ModelListMobileView — subtitle filter links', () => {
    beforeEach(() => setActivePinia(createPinia()))

    // vue-router is module-mocked (top of file) without RouterLink, so register a stub
    // that exposes the resolved `to` target for assertion.
    const RouterLinkStub = {
        name: 'RouterLink',
        props: ['to'],
        template: '<a class="rl-stub" :data-to="JSON.stringify(to)"><slot/></a>',
    }
    const numrecipeCol = {key: 'numrecipe', title: 'Recipes', filterLink: {route: 'SearchPage', param: 'foods'}}

    function mountWithSubtitle(item: any) {
        const settings = {
            quickActionKeys: computed(() => []),
            mobileSubtitleKeys: computed(() => ['numrecipe']),
            swipeEnabled: ref(false),
            swipeLeftKeys: computed(() => []),
            swipeRightKeys: computed(() => []),
            swipeHintDismissed: ref(false),
        } as any
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Recipes: 'Recipes'}}, missingWarn: false, fallbackWarn: false})
        return mount(ModelListMobileView, {
            props: {
                items: [item], itemsLength: 1, loading: false, page: 1, itemsPerPage: 10,
                selectMode: false, selectedItems: [], allColumns: [numrecipeCol], actionDefs: [],
                groupedActionDefs: new Map(), getToggleState: () => false,
                treeActive: false, treeSuspended: false,
                expandedIds: new Set<number>(), loadingIds: new Set<number>(),
                toggleExpand: vi.fn(), settingsKey: 'food', labelField: 'name',
            },
            global: {
                plugins: [createPinia(), i18n],
                provide: {[MODEL_LIST_SETTINGS_KEY as unknown as string]: settings},
                components: {RouterLink: RouterLinkStub},
                stubs: {ActionMenu: {template: '<div/>'}},
            },
        })
    }

    it('renders the recipe count as a filter link when > 0', () => {
        const w = mountWithSubtitle({id: 42, name: 'Butter', numrecipe: 5})
        const link = w.find('a.rl-stub')
        expect(link.exists()).toBe(true)
        expect(link.text()).toContain('Recipes: 5')
        expect(JSON.parse(link.attributes('data-to')!)).toEqual({name: 'SearchPage', query: {foods: 42, includeChildren: 'false'}})
    })

    it('renders the recipe count as plain text (no link) when 0', () => {
        const w = mountWithSubtitle({id: 42, name: 'Butter', numrecipe: 0})
        expect(w.find('a.rl-stub').exists()).toBe(false)
        expect(w.text()).toContain('Recipes: 0')
    })
})

describe('ModelListMobileView — before-footer slot', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('shows what a parent puts in the before-footer slot', () => {
        const w = mountView({items: [{id: 1, name: 'Butter'}], itemsLength: 1}, {'before-footer': '<div class="stats-probe">stats</div>'})

        expect(w.find('.stats-probe').exists()).toBe(true)
        // the page pages the list: the bar has to be outside the page's column to span the screen
        expect(w.find('[data-test="pagination-bar"]').exists()).toBe(false)
    })
})

// a phone list has one column: a "Name" heading over it says nothing. In select mode the row holds "select all".
describe('ModelListMobileView — heading row', () => {
    beforeEach(() => setActivePinia(createPinia()))
    const items = [{id: 1, name: 'Butter'}]

    it('has no heading row', () => {
        expect(mountView({items, itemsLength: 1}).find('.mobile-list-header').exists()).toBe(false)
    })

    it('has one in select mode, with select all', () => {
        const header = mountView({items, itemsLength: 1, selectMode: true}).get('.mobile-list-header')

        expect(header.find('input[type="checkbox"]').exists()).toBe(true)
    })
})

describe('ModelListMobileView interactions', () => {
    let mounted: any[] = []

    beforeEach(() => setActivePinia(createPinia()))
    afterEach(() => {
        useTouchDetect().hasTouchInput.value = false
        mounted.forEach(w => w.unmount())
        mounted = []
    })

    const actionDefs = [
        {key: 'edit', labelKey: 'Edit', icon: 'fa-solid fa-pen'},
        {key: 'delete', labelKey: 'Delete', icon: 'fa-solid fa-trash', isDanger: true},
        {key: 'merge', labelKey: 'Merge', icon: 'fa-solid fa-arrows-to-dot'},
    ]
    const items = [{id: 1, name: 'Butter'}, {id: 2, name: 'Flour'}]

    const ActionMenuStub = {
        name: 'ActionMenu',
        props: ['item', 'quickActionKeys'],
        emits: ['action'],
        template: '<button class="menu-probe" @click="$emit(\'action\', \'merge\', item)"/>',
    }

    function mountInteractive(props: Record<string, any> = {}, settingsOver: Record<string, any> = {}) {
        const settings = {
            quickActionKeys: computed(() => []),
            mobileSubtitleKeys: computed(() => []),
            swipeEnabled: ref(false),
            swipeLeftKeys: computed(() => []),
            swipeRightKeys: computed(() => []),
            swipeHintDismissed: ref(false),
            ...settingsOver,
        } as any
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        const wrapper = mount(ModelListMobileView, {
            props: {
                items, itemsLength: items.length, loading: false, page: 1, itemsPerPage: 10,
                selectMode: false, selectedItems: [], allColumns: [], actionDefs,
                groupedActionDefs: new Map(), getToggleState: () => false,
                treeActive: false, treeSuspended: false,
                expandedIds: new Set<number>(), loadingIds: new Set<number>(),
                toggleExpand: vi.fn(), settingsKey: 'food', labelField: 'name',
                ...(props as any),
            },
            global: {
                plugins: [createPinia(), i18n],
                provide: {[MODEL_LIST_SETTINGS_KEY as unknown as string]: settings},
                stubs: {ActionMenu: ActionMenuStub},
            },
        })
        mounted.push(wrapper)
        return {wrapper, settings}
    }

    const names = (w: any) => w.findAll('.v-list-item-title').map((t: any) => t.text())
    const boxes = (w: any) => w.findAll('input[type="checkbox"]')

    it('lists every item in order and asks for the current page on mount', () => {
        const {wrapper} = mountInteractive({page: 3, itemsPerPage: 25})

        expect(names(wrapper)).toEqual(['Butter', 'Flour'])
        expect(wrapper.emitted('update:options')).toEqual([[{page: 3, itemsPerPage: 25}]])
    })

    it('adds and removes the ticked row in select mode', async () => {
        const {wrapper} = mountInteractive({selectMode: true, selectedItems: [items[0]]})

        await boxes(wrapper)[2].setValue(true)
        expect(wrapper.emitted('update:selectedItems')!.at(-1)![0]).toEqual([items[0], items[1]])

        await boxes(wrapper)[1].setValue(false)
        expect(wrapper.emitted('update:selectedItems')!.at(-1)![0]).toEqual([])
    })

    it('select all adds this page to the selection of other pages, and unticking removes only this page', async () => {
        const other = {id: 99, name: 'Salt'}
        const first = mountInteractive({selectMode: true, selectedItems: [other]})
        await boxes(first.wrapper)[0].setValue(true)
        expect(first.wrapper.emitted('update:selectedItems')!.at(-1)![0]).toEqual([other, ...items])

        const second = mountInteractive({selectMode: true, selectedItems: [other, ...items]})
        await boxes(second.wrapper)[0].setValue(false)
        expect(second.wrapper.emitted('update:selectedItems')!.at(-1)![0]).toEqual([other])
    })

    it('expands the node whose chevron is tapped, and only nodes with children have one', async () => {
        const toggleExpand = vi.fn()
        const {wrapper} = mountInteractive({
            treeActive: true, toggleExpand, expandedIds: new Set([2]),
            items: [{id: 1, name: 'Butter', numchild: 0}, {id: 2, name: 'Flour', numchild: 3}],
        })
        const chevrons = wrapper.findAll('[aria-label="Toggle"]')

        expect(chevrons).toHaveLength(1)
        expect(chevrons[0].attributes('aria-expanded')).toBe('true')
        await chevrons[0].trigger('click')
        expect(toggleExpand.mock.calls).toEqual([[2]])
    })

    it('asks for more children of the parent from a Load More row', async () => {
        const {wrapper} = mountInteractive({treeActive: true, items: [{id: -5, name: '', _isLoadMore: true, _parentId: 5}]})

        await wrapper.findAll('button').find(b => b.text().includes('Load_More'))!.trigger('click')

        expect(wrapper.emitted('load-more')).toEqual([[5]])
    })

    it('gives the row menu three quick actions at most and passes its action on', async () => {
        const {wrapper} = mountInteractive({}, {quickActionKeys: computed(() => ['a', 'b', 'c', 'd'])})

        expect(wrapper.findAllComponents(ActionMenuStub)[1].props('quickActionKeys')).toEqual(['a', 'b', 'c'])
        await wrapper.findAll('.menu-probe')[1].trigger('click')
        expect(wrapper.emitted('action')).toEqual([['merge', items[1]]])
    })

    describe('swipe', () => {
        const swipeSettings = () => ({
            swipeEnabled: ref(true),
            swipeLeftKeys: computed(() => ['edit', 'delete']),
            swipeRightKeys: computed(() => ['merge']),
        })

        function drag(wrapper: any, row: number, dx: number) {
            const content = wrapper.findAll('.mobile-list-content')[row].element
            dispatchTouch(content, 'touchstart', [{x: 800, y: 10}])
            dispatchTouch(content, 'touchmove', [{x: 800 + dx, y: 10}])
            dispatchTouch(content, 'touchend', [])
        }

        it('has no swipe actions on a device without touch', () => {
            const {wrapper} = mountInteractive({}, swipeSettings())
            expect(wrapper.findAll('[data-swipe-action]')).toHaveLength(0)
        })

        it('runs the tapped swipe action on the row it belongs to', async () => {
            useTouchDetect().hasTouchInput.value = true
            const {wrapper} = mountInteractive({}, swipeSettings())
            const row = wrapper.findAll('.mobile-list-item')[1]

            expect(row.findAll('[data-swipe-action]').map(b => b.text())).toEqual(['Merge', 'Edit', 'Delete'])
            await row.findAll('[data-swipe-action]')[1].trigger('touchend')

            expect(wrapper.emitted('action')).toEqual([['edit', items[1]]])
        })

        it('runs the outermost left action, and the only right one, on a full swipe', async () => {
            useTouchDetect().hasTouchInput.value = true
            const {wrapper} = mountInteractive({}, swipeSettings())

            drag(wrapper, 0, -700)
            drag(wrapper, 1, 700)

            expect(wrapper.emitted('action')).toEqual([['delete', items[0]], ['merge', items[1]]])
        })

        it('snaps open on a short swipe without running anything', async () => {
            useTouchDetect().hasTouchInput.value = true
            const {wrapper} = mountInteractive({}, swipeSettings())

            drag(wrapper, 0, -100)
            await wrapper.vm.$nextTick()

            expect((wrapper.findAll('.mobile-list-content')[0].element as HTMLElement).style.transform).toBe('translateX(-128px)')
            expect(wrapper.emitted('action')).toBeUndefined()
        })

        it('drops the swipe hint once it is dismissed', async () => {
            useTouchDetect().hasTouchInput.value = true
            const {wrapper, settings} = mountInteractive({}, swipeSettings())

            await wrapper.get('[aria-label="Dismiss"]').trigger('click')

            expect(settings.swipeHintDismissed.value).toBe(true)
            expect(wrapper.text()).not.toContain('SwipeHint')
        })
    })
})
