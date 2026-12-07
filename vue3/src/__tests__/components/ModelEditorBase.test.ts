import {describe, it, expect, beforeEach, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory, matchedRouteKey} from 'vue-router'
import {computed, defineComponent, h} from 'vue'

import ModelEditorBase from '@/components/model_editors/ModelEditorBase.vue'
import {GenericModel} from '@/types/Models'

async function mountBase(overrides: Partial<any> = {}, extraStubs: Record<string, any> = {}) {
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

describe('ModelEditorBase recipe edit', () => {
    it('renders the action bar for a Recipe model', async () => {
        const w = await mountBase()
        expect(w.html().includes('v-card-actions'), 'action bar must render for recipes').toBe(true)
        const saveBtn = w.findAll('.v-btn').find(b => b.text().includes('Save'))
        expect(saveBtn, 'Save button must be present for recipes').toBeDefined()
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
        expect(open).toHaveBeenCalledWith(expect.objectContaining({entries: [{text: 'Butter', subtext: 'Recipe'}], confirmColor: 'delete'}))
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

