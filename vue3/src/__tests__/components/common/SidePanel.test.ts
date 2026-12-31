/**
 * SidePanel is the one panel beside a page: a drawer on the right on a desktop, a bottom sheet (the dialog shell's) on a phone. Neither
 * closes by itself when the window is resized or the route changes (filters write to the route on every change).
 */
import {afterEach, beforeEach, describe, expect, it} from 'vitest'
import {defineComponent, h} from 'vue'
import {createMemoryHistory, createRouter} from 'vue-router'
import {VLayout} from 'vuetify/components'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import SidePanel from '@/components/common/SidePanel.vue'
import DialogShell from '@/components/dialogs/DialogShell.vue'
import {setTestDisplay} from '../../testDisplay'
import {removeScroller} from '../../scrollContainer'

const Drawer = defineComponent({
    name: 'VNavigationDrawer',
    props: {modelValue: Boolean, location: String, disableRouteWatcher: Boolean, disableResizeWatcher: Boolean},
    setup: (_, {slots}) => () => h('div', {class: 'drawer-stub'}, slots.default?.()),
})

const content = {
    default: () => h('p', {class: 'body-content'}, 'the body'),
    toolbar: () => h('div', {class: 'tabs'}, 'tabs'),
    'header-actions': () => h('button', {class: 'help'}, 'help'),
}

function mountPanel(props: Record<string, unknown> = {}, slots: Record<string, unknown> = {}) {
    return mount(SidePanel, {
        props: {modelValue: true, title: 'Gin', ...props},
        slots: {...content, ...slots} as any,
        attachTo: document.body,
        global: {
            plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {Close: 'Close', Pin: 'Pin', Unpin: 'Unpin'}}, missingWarn: false, fallbackWarn: false})],
            stubs: {
                VNavigationDrawer: Drawer,
                VBottomSheet: {inheritAttrs: false, template: '<div class="sheet-stub"><slot /></div>'},
                VToolbar: {template: '<div><slot /></div>'},
                VToolbarTitle: {template: '<div><slot /></div>'},
                VTooltip: true,
            },
        },
    })
}

beforeEach(() => setTestDisplay({mobileBreakpoint: 0}))
afterEach(removeScroller)

describe('SidePanel on a desktop', () => {
    it('is a drawer on the right that neither a resize nor a route change closes', () => {
        const drawer = mountPanel().getComponent(Drawer)
        expect(drawer.props('location')).toBe('right')
        expect(drawer.props('disableRouteWatcher')).toBe(true)
        expect(drawer.props('disableResizeWatcher')).toBe(true)
    })

    it('shows the title, the header actions, the toolbar and the body', () => {
        const w = mountPanel()
        expect(w.text()).toContain('Gin')
        for (const part of ['.help', '.tabs', '.body-content']) expect(w.find(`.drawer-stub ${part}`).exists()).toBe(true)
    })

    it('closes and unpins from its close button', async () => {
        const w = mountPanel({pinnable: true, pinned: true})
        await w.get('[aria-label="Close"]').trigger('click')
        expect(w.emitted('update:modelValue')).toEqual([[false]])
        expect(w.emitted('update:pinned')).toEqual([[false]])
    })

    it('has a pin button only when it can be pinned', async () => {
        expect(mountPanel().find('[aria-label="Pin"]').exists()).toBe(false)
        const w = mountPanel({pinnable: true})
        await w.get('[aria-label="Pin"]').trigger('click')
        expect(w.emitted('update:pinned')).toEqual([[true]])
    })
})

describe('SidePanel on a phone', () => {
    beforeEach(() => setTestDisplay({mobileBreakpoint: 9999}))

    it('is the dialog shell\'s bottom sheet with the same title, actions, toolbar and body', () => {
        const w = mountPanel()
        expect(w.find('.drawer-stub').exists()).toBe(false)
        expect(w.getComponent(DialogShell).props('sheet')).toBe(true)
        expect(w.get('.sheet-stub').text()).toContain('Gin')
        for (const part of ['.help', '.tabs', '.body-content']) expect(w.find(`.sheet-stub ${part}`).exists()).toBe(true)
    })

    // with no title the tabs are the header: no empty row above them with only the close button on it
    it('puts the toolbar on the close button\'s row when there is no title', () => {
        const w = mountPanel({title: ''})
        expect(w.get('.sheet-stub .v-card-title').find('.tabs').exists()).toBe(true)
        expect(w.findAll('.sheet-stub .tabs')).toHaveLength(1)
    })

    it('has a footer only when given one, with no Cancel of its own', () => {
        expect(mountPanel().find('.chrome-bar--bottom').exists()).toBe(false)
        const w = mountPanel({}, {footer: () => h('button', {class: 'done'}, 'Done'), 'footer-start': () => h('button', {class: 'clear'}, 'Clear')})
        expect(w.findAll('.chrome-bar--bottom button').map(b => b.text()).filter(Boolean)).toEqual(['Clear', 'Done'])
    })

    it('can be asked to be a sheet on a desktop too', () => {
        setTestDisplay({mobileBreakpoint: 0})
        expect(mountPanel({useSheet: true}).find('.sheet-stub').exists()).toBe(true)
    })
})

// the real drawer: it closes itself when it turns temporary (unpinned) or the route changes, unless told not to
describe('SidePanel drawer, as Vuetify draws it', () => {
    const mounted: {unmount: () => void}[] = []
    afterEach(() => mounted.splice(0).forEach(w => w.unmount()))

    async function mountReal() {
        const router = createRouter({history: createMemoryHistory(), routes: [{path: '/:p*', component: {template: '<div/>'}}]})
        await router.push('/')
        const events: unknown[] = []
        const Host = defineComponent({
            props: {pinned: Boolean},
            setup: (props) => () => h(VLayout, null, () => h(SidePanel, {
                modelValue: true, title: 'Gin', pinned: props.pinned, 'onUpdate:modelValue': (v: boolean) => events.push(v),
            })),
        })
        const w = mount(Host, {
            props: {pinned: true},
            attachTo: document.body,
            global: {plugins: [router, createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})]},
        })
        mounted.push(w)
        await flushPromises()
        return {w, router, events, drawer: () => w.get('.v-navigation-drawer')}
    }

    it('stays open when it is unpinned', async () => {
        const {w, events, drawer} = await mountReal()
        expect(drawer().classes()).toContain('v-navigation-drawer--active')

        await w.setProps({pinned: false})
        await flushPromises()

        expect(drawer().classes()).toContain('v-navigation-drawer--temporary')
        expect(drawer().classes()).toContain('v-navigation-drawer--active')
        expect(events).not.toContain(false)
    })

    it('stays open when the address changes while it is not pinned', async () => {
        const {w, router, events, drawer} = await mountReal()
        await w.setProps({pinned: false})
        await flushPromises()

        await router.push('/?makenow=1')
        await flushPromises()

        expect(drawer().classes()).toContain('v-navigation-drawer--active')
        expect(events).not.toContain(false)
    })

    it('is on the right', async () => {
        const {drawer} = await mountReal()
        expect(drawer().classes()).toContain('v-navigation-drawer--right')
    })
})
