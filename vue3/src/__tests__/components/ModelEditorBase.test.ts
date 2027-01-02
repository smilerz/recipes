import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory, matchedRouteKey} from 'vue-router'
import {computed, defineComponent, h} from 'vue'
import {VTextField} from 'vuetify/components'

import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => ({...(await importOriginal<any>()), ApiApi: class { constructor() { return apiMock } }}))

import ModelEditorBase from '@/components/model_editors/ModelEditorBase.vue'
import DialogShell from '@/components/dialogs/DialogShell.vue'
import {GenericModel} from '@/types/Models'
import {setTestDisplay} from '../testDisplay'
import {adoptScroller, makePageScroller, removeScroller, scrollTo} from '../scrollContainer'

async function mountBase(overrides: Partial<any> = {}, extraStubs: Record<string, any> = {}, mountOptions: Record<string, any> = {}) {
    const modelClass = Object.assign(Object.create(GenericModel.prototype), {
        model: {
            name: 'Recipe',
            icon: 'fa-solid fa-book',
            localizationKey: 'Recipe',
            disableCreate: false,
            disableDelete: false,
            disableUpdate: false,
            isAdvancedDelete: true,
        },
    })
    const i18n = createI18n({
        legacy: false, locale: 'en',
        messages: {en: {Save: 'Save', Delete: 'Delete', Create: 'Create', Recipe: 'Recipe', unsaved: 'unsaved', WarnPageLeave: 'unsaved', Confirm: 'Confirm', Cancel: 'Cancel'}},
        missingWarn: false, fallbackWarn: false,
    })
    const router = createRouter({history: createMemoryHistory(), routes: [
        {path: '/', component: {template: '<div/>'}},
        {path: '/edit/:model/:id?', name: 'ModelDeletePage', component: {template: '<div/>'}},
    ]})
    await router.push('/')
    await router.isReady()
    const wrapper = mount(ModelEditorBase, {
        ...mountOptions,
        props: {
            loading: false,
            dialog: false,
            objectName: 'Butter',
            modelClass: modelClass as any,
            editingObject: {id: 1, name: 'Butter'} as any,
            isUpdate: true,
            isChanged: false,
            ...overrides,
        },
        global: {
            plugins: [i18n, router],
            // what a <router-view> provides to the page inside it: the editor guards leaving it (onBeforeRouteLeave)
            provide: {[matchedRouteKey as unknown as symbol]: computed(() => router.currentRoute.value.matched[0])},
            stubs: {
                'v-closable-card-title': {template: '<div class="stub-title"/>'},
                ...extraStubs,
            },
        },
    })
    return Object.assign(wrapper, {router})
}

// an editor gives only its fields: the base puts them in the card's body, in a form that is disabled while the editor loads
describe('ModelEditorBase body', () => {
    const fields = () => h('input', {class: 'field'})

    it('puts the fields of an editor in a form in the card body', async () => {
        const w = await mountBase({}, {}, {slots: {default: fields}})
        expect(w.find('.v-card-text form .field').exists()).toBe(true)
        expect(w.findAll('.field')).toHaveLength(1)
        expect(w.find('.v-card-actions .field').exists()).toBe(false)
    })

    it('disables the form while the editor loads', async () => {
        const idle = await mountBase({loading: false}, {}, {slots: {default: fields}})
        expect(idle.findComponent({name: 'VForm'}).props('disabled')).toBe(false)
        expect((await mountBase({loading: true}, {}, {slots: {default: fields}})).findComponent({name: 'VForm'}).props('disabled')).toBe(true)

        // and what the form holds really cannot be typed into
        const real = {default: () => h(VTextField)}
        expect((await mountBase({loading: false}, {}, {slots: real})).get('input').element.disabled).toBe(false)
        expect((await mountBase({loading: true}, {}, {slots: real})).get('input').element.disabled).toBe(true)
    })

    it('leaves the whole body to an editor that fills the body slot', async () => {
        const w = await mountBase({}, {}, {slots: {body: () => h('div', {class: 'own-body'})}})
        expect(w.find('.own-body').exists()).toBe(true)
        expect(w.find('form').exists()).toBe(false)
    })
})

describe('ModelEditorBase recipe edit', () => {
    it('renders the action bar for a Recipe model', async () => {
        const w = await mountBase()
        expect(w.html().includes('v-card-actions'), 'action bar must render for recipes').toBe(true)
        const saveBtn = w.findAll('.v-btn').find(b => b.text().includes('Save'))
        expect(saveBtn, 'Save button must be present for recipes').toBeDefined()
        expect(w.findAll('.v-card-actions .v-btn').map(b => b.text())).toEqual(['Delete', 'Save'])
    })

    // (on a page the footer is a bar over the content and takes no more room than its buttons need; a dialog's keeps its room)
    it('has a footer that takes no more room than its buttons on a page, not in a dialog', async () => {
        expect((await mountBase({dialog: false})).find('.v-card-actions').classes()).toContain('dialog-actions--compact')
        expect((await mountBase({dialog: true})).find('.v-card-actions').classes()).not.toContain('dialog-actions--compact')
        expect((await mountBase({dialog: false})).findComponent({name: 'DialogActions'}).props('compact')).toBe(true)
        expect((await mountBase({dialog: true})).findComponent({name: 'DialogActions'}).props('compact')).toBe(false)
    })
})

// what the editor asks before it deletes, and before it throws away unsaved changes, goes through the app's one confirmation dialog
describe('ModelEditorBase confirmations', () => {
    const open = vi.fn()
    const ConfirmStub = defineComponent({setup(_, {expose}) { expose({open}); return () => h('div', {class: 'stub-confirm'}) }})
    // the header's close button, which the base listens to
    const TitleStub = defineComponent({emits: ['close'], setup(_, {emit}) { return () => h('button', {class: 'stub-close', onClick: () => emit('close')}) }})
    const simpleDelete = () => Object.assign(Object.create(GenericModel.prototype), {
        model: {name: 'Unit', icon: 'fa-solid fa-scale', localizationKey: 'Recipe', disableCreate: false, disableDelete: false, disableUpdate: false, isAdvancedDelete: false},
    })

    beforeEach(() => open.mockReset())

    it('asks before deleting, naming the object, and deletes only on a yes', async () => {
        open.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
        const w = await mountBase({modelClass: simpleDelete()}, {ActionConfirmDialog: ConfirmStub})
        const remove = () => w.findAll('.v-btn').find(b => b.text().includes('Delete'))!

        await remove().trigger('click')
        await flushPromises()
        expect(open).toHaveBeenCalledWith(expect.objectContaining({entries: [{text: 'Butter', subtext: 'Recipe'}], confirmColor: 'error'}))
        expect(w.emitted('delete')).toHaveLength(1)

        await remove().trigger('click')
        await flushPromises()
        expect(w.emitted('delete')).toHaveLength(1)
    })

    it('closes at once when nothing was changed', async () => {
        const w = await mountBase({dialog: true, isChanged: false}, {ActionConfirmDialog: ConfirmStub, 'v-closable-card-title': TitleStub})

        await w.get('.stub-close').trigger('click')
        await flushPromises()

        expect(open).not.toHaveBeenCalled()
        expect(w.emitted('close')).toHaveLength(1)
    })

    it('asks before closing with unsaved changes, and closes only on a yes', async () => {
        open.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
        const w = await mountBase({dialog: true, isChanged: true}, {ActionConfirmDialog: ConfirmStub, 'v-closable-card-title': TitleStub})

        await w.get('.stub-close').trigger('click')
        await flushPromises()
        expect(open).toHaveBeenCalledWith(expect.objectContaining({title: 'Confirm', message: 'unsaved', confirmLabel: 'Confirm', confirmColor: 'warning'}))
        expect(w.emitted('close')).toBeUndefined()

        await w.get('.stub-close').trigger('click')
        await flushPromises()
        expect(w.emitted('close')).toHaveLength(1)
    })

    it('asks before leaving the page with unsaved changes, and leaves only on a yes', async () => {
        open.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
        const w = await mountBase({isChanged: true}, {ActionConfirmDialog: ConfirmStub})

        await w.router.push('/edit/Food/1')
        await flushPromises()
        expect(open).toHaveBeenCalledTimes(1)
        expect(w.router.currentRoute.value.path).toBe('/')

        await w.router.push('/edit/Food/1')
        await flushPromises()
        expect(w.router.currentRoute.value.path).toBe('/edit/Food/1')
    })

    it('leaves the page without asking when nothing was changed', async () => {
        const w = await mountBase({isChanged: false}, {ActionConfirmDialog: ConfirmStub})

        await w.router.push('/edit/Food/1')
        await flushPromises()

        expect(open).not.toHaveBeenCalled()
        expect(w.router.currentRoute.value.path).toBe('/edit/Food/1')
    })
})

// in a dialog the editor's header and footer are pinned to its card and, on mobile, step aside while the content scrolls (like DialogShell);
// as a page they are what they always were
describe('ModelEditorBase header and footer bars', () => {
    const REAL_TITLE = {'v-closable-card-title': false}
    const toolbar = {toolbar: () => h('div', {class: 'my-tabs'}, 'tabs')}

    beforeEach(() => setTestDisplay({mobileBreakpoint: 9999}))
    afterEach(removeScroller)

    it('pins the header and the footer in a dialog', async () => {
        const w = await mountBase({dialog: true}, REAL_TITLE)

        expect(w.get('.chrome-bar--top').text()).toContain('Butter')
        expect(w.get('.chrome-bar--bottom').text()).toContain('Save')
    })

    it('pins only the action bar on a page: the title is content and scrolls away with it', async () => {
        const w = await mountBase({dialog: false}, REAL_TITLE)

        expect(w.find('.chrome-bar--top').exists()).toBe(false)
        expect(w.get('.v-card-title').text()).toContain('Butter')
        expect(w.get('.chrome-bar--bottom').text()).toContain('Save')
    })

    it('has a toolbar under the title for tabs, in the same bar as the title in a dialog', async () => {
        const w = await mountBase({dialog: true}, REAL_TITLE, {slots: toolbar})

        expect(w.get('.chrome-bar--top .my-tabs').text()).toBe('tabs')
    })

    it('has the toolbar on a page too', async () => {
        const w = await mountBase({dialog: false}, REAL_TITLE, {slots: toolbar})

        expect(w.get('.my-tabs').text()).toBe('tabs')
        // under the title, above the fields
        const follows = (a: string, b: string) => !!(w.get(a).element.compareDocumentPosition(w.get(b).element) & Node.DOCUMENT_POSITION_FOLLOWING)
        expect(follows('.v-card-title', '.my-tabs')).toBe(true)
        expect(follows('.my-tabs', 'form')).toBe(true)
        expect(w.findAll('.my-tabs')).toHaveLength(1)
    })

    it('collapses the action bar of a page on mobile while the page scrolls down, and brings it back on scrolling up', async () => {
        makePageScroller()
        const w = await mountBase({dialog: false}, REAL_TITLE, {attachTo: document.body})

        await scrollTo(200)
        expect(w.get('.chrome-bar--bottom').classes()).toContain('chrome-bar--collapsed')

        await scrollTo(175)
        await scrollTo(150)
        expect(w.get('.chrome-bar--bottom').classes()).not.toContain('chrome-bar--collapsed')
        w.unmount()
    })

    it('does not follow its own card on a page, only the page scrolls there', async () => {
        const w = await mountBase({dialog: false}, REAL_TITLE, {attachTo: document.body})
        adoptScroller(w.get('.v-card').element as HTMLElement)

        await scrollTo(200)

        expect(w.get('.chrome-bar--bottom').classes()).not.toContain('chrome-bar--collapsed')
        w.unmount()
    })

    it('collapses both bars on mobile while the editor scrolls down: its card is the scroller they follow', async () => {
        const w = await mountBase({dialog: true}, REAL_TITLE, {attachTo: document.body})
        adoptScroller(w.get('.v-card').element as HTMLElement)

        await scrollTo(200)

        expect(w.get('.chrome-bar--top').classes()).toContain('chrome-bar--collapsed')
        expect(w.get('.chrome-bar--bottom').classes()).toContain('chrome-bar--collapsed')
        w.unmount()
    })
})

// an editor in a dialog is left the same way as any other dialog: the header's close button and a neutral Cancel
describe('ModelEditorBase footer in a dialog', () => {
    const labels = (w: Awaited<ReturnType<typeof mountBase>>) => w.findAll('.v-card-actions .v-btn').map(b => b.text())

    it('has Delete apart at the left, then Cancel and Save', async () => {
        const w = await mountBase({dialog: true})

        expect(labels(w)).toEqual(['Delete', 'Cancel', 'Save'])
        expect(w.get('.dialog-dismiss').classes()).toContain('v-btn--variant-tonal')
    })

    it('closes from Cancel as it does from the header', async () => {
        const w = await mountBase({dialog: true})

        await w.get('.dialog-dismiss').trigger('click')
        await flushPromises()

        expect(w.emitted('close')).toHaveLength(1)
    })
})

// one rule for every delete: a plain confirmation when nothing else is affected, otherwise the delete page, which shows what is
describe('ModelEditorBase delete of a model that others can depend on', () => {
    const open = vi.fn()
    const ConfirmStub = defineComponent({setup(_, {expose}) { expose({open}); return () => h('div', {class: 'stub-confirm'}) }})
    const summary = (counts: Record<string, number>) => [{id: 1, protecting: 0, cascading: 0, nulling: 0, shopping: 0, ...counts}]

    beforeEach(() => {
        resetApiMock()
        open.mockReset().mockResolvedValue(true)
    })

    async function pressDelete() {
        const w = await mountBase({}, {ActionConfirmDialog: ConfirmStub})
        await w.findAll('.v-btn').find(b => b.text().includes('Delete'))!.trigger('click')
        await flushPromises()
        return w
    }

    it('confirms and deletes when nothing else is affected', async () => {
        ;(apiMock as any).apiRecipeDeleteSummaryList = vi.fn().mockResolvedValue(summary({}))
        const w = await pressDelete()

        expect((apiMock as any).apiRecipeDeleteSummaryList).toHaveBeenCalledWith({ids: [1]})
        expect(open).toHaveBeenCalled()
        expect(w.emitted('delete')).toHaveLength(1)
        expect(w.router.currentRoute.value.path).toBe('/')
    })

    it.each(['protecting', 'cascading', 'nulling'])('goes to the delete page when something is %s', async kind => {
        ;(apiMock as any).apiRecipeDeleteSummaryList = vi.fn().mockResolvedValue(summary({[kind]: 2}))
        const w = await pressDelete()

        expect(w.router.currentRoute.value.name).toBe('ModelDeletePage')
        expect(open).not.toHaveBeenCalled()
        expect(w.emitted('delete')).toBeUndefined()
    })

    it('goes to the delete page when it cannot tell', async () => {
        ;(apiMock as any).apiRecipeDeleteSummaryList = vi.fn().mockRejectedValue(new Error('down'))
        const w = await pressDelete()

        expect(w.router.currentRoute.value.name).toBe('ModelDeletePage')
        expect(open).not.toHaveBeenCalled()
    })
})

describe('ModelEditorBase delete of a meal plan', () => {
    const open = vi.fn()
    const ConfirmStub = defineComponent({setup(_, {expose}) { expose({open}); return () => h('div', {class: 'stub-confirm'}) }})
    const mealPlan = () => Object.assign(Object.create(GenericModel.prototype), {
        model: {name: 'MealPlan', icon: 'fa-solid fa-calendar', localizationKey: 'Meal_Plan', disableCreate: false, disableDelete: false, disableUpdate: false},
    })

    beforeEach(() => {
        resetApiMock()
        open.mockReset().mockResolvedValue(false)
    })

    it.each([[3, true], [0, false]])('says how many shopping items go with it (%s)', async (shopping, said) => {
        ;(apiMock as any).apiMealPlanDeleteSummaryList = vi.fn().mockResolvedValue([{id: 1, protecting: 0, cascading: shopping, nulling: 0, shopping}])
        const w = await mountBase({modelClass: mealPlan()}, {ActionConfirmDialog: ConfirmStub})

        await w.findAll('.v-btn').find(b => b.text().includes('Delete'))!.trigger('click')
        await flushPromises()

        expect(open.mock.calls[0][0].message.includes('ShoppingItemsDeletedToo')).toBe(said)
    })
})

describe('ModelEditorBase Ctrl+S', () => {
    const press = (init: KeyboardEventInit) => {
        const event = new KeyboardEvent('keydown', {cancelable: true, ...init})
        window.dispatchEvent(event)
        return event
    }

    it('saves once, in place of the browser saving the page, and no longer once the editor is gone', async () => {
        const w = await mountBase()

        const event = press({code: 'KeyS', ctrlKey: true})

        expect(w.emitted('save')).toHaveLength(1)
        expect(event.defaultPrevented).toBe(true)

        w.unmount()
        expect(press({code: 'KeyS', ctrlKey: true}).defaultPrevented).toBe(false)
    })

    it.each([['S alone', {code: 'KeyS'}], ['another key with Ctrl', {code: 'KeyA', ctrlKey: true}]])('leaves %s alone', async (_name, init) => {
        const w = await mountBase()

        const event = press(init)

        expect(w.emitted('save')).toBeUndefined()
        expect(event.defaultPrevented).toBe(false)
        w.unmount()
    })

    it.each([['loading', {loading: true}], ['without its record', {loadFailed: true}]])('saves nothing while the editor is %s', async (_name, state) => {
        const w = await mountBase(state)

        press({code: 'KeyS', ctrlKey: true})

        expect(w.emitted('save')).toBeUndefined()
        w.unmount()
    })

    it('saves with Cmd+S too', async () => {
        const w = await mountBase()

        const event = press({code: 'KeyS', metaKey: true})

        expect(w.emitted('save')).toHaveLength(1)
        expect(event.defaultPrevented).toBe(true)
    })

    it('saves only the editor on top of another, and the one below once that is gone', async () => {
        const below = await mountBase()
        const top = await mountBase()

        press({code: 'KeyS', ctrlKey: true})

        expect(top.emitted('save')).toHaveLength(1)
        expect(below.emitted('save')).toBeUndefined()

        top.unmount()
        press({code: 'KeyS', ctrlKey: true})

        expect(below.emitted('save')).toHaveLength(1)
    })

    it('does not save the editor below while the one on top is loading', async () => {
        const below = await mountBase()
        await mountBase({loading: true})

        const event = press({code: 'KeyS', ctrlKey: true})

        expect(below.emitted('save')).toBeUndefined()
        expect(event.defaultPrevented).toBe(true)
    })

    it('saves nothing while a dialog is open over the editor, and saves again once it is closed', async () => {
        const w = await mountBase()
        const dialog = mount(DialogShell, {
            props: {modelValue: false},
            global: {
                plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {Close: 'Close'}}, missingWarn: false, fallbackWarn: false})],
                stubs: {VDialog: {template: '<div><slot/></div>'}},
            },
        })
        await dialog.setProps({modelValue: true})

        const covered = press({code: 'KeyS', ctrlKey: true})

        expect(w.emitted('save')).toBeUndefined()
        // not the browser's page save either: the user meant the editor's Ctrl+S
        expect(covered.defaultPrevented).toBe(true)

        await dialog.setProps({modelValue: false})
        press({code: 'KeyS', ctrlKey: true})

        expect(w.emitted('save')).toHaveLength(1)
    })

    it('leaves the key to the browser on a dialog with no editor under it', async () => {
        mount(DialogShell, {
            props: {modelValue: true},
            global: {
                plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {Close: 'Close'}}, missingWarn: false, fallbackWarn: false})],
                stubs: {VDialog: {template: '<div><slot/></div>'}},
            },
        })

        expect(press({code: 'KeyS', ctrlKey: true}).defaultPrevented).toBe(false)
    })
})

describe('ModelEditorBase when the record could not be read', () => {
    const slots = {default: () => h('input', {class: 'field'}), toolbar: () => h('div', {class: 'my-tabs'})}

    it('shows the failure with Retry in place of the fields, and no way to create, save or delete', async () => {
        const w = await mountBase({dialog: true, loadFailed: true, isUpdate: false}, {'v-closable-card-title': false}, {slots})
        const labels = () => w.findAll('.v-card-actions .v-btn').map(b => b.text())

        expect(w.find('.state-block--error').exists()).toBe(true)
        expect(w.find('.field').exists()).toBe(false)
        expect(w.find('.my-tabs').exists()).toBe(false)
        expect(labels()).toEqual(['Cancel'])
        await w.setProps({isUpdate: true})
        expect(labels()).toEqual(['Cancel'])

        await w.get('[data-test="editor-load-retry"]').trigger('click')
        expect(w.emitted('retry')).toHaveLength(1)
        w.unmount()
    })
})
