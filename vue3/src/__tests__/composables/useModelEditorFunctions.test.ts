import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { defineComponent, nextTick, reactive } from 'vue'
import { mount } from '@vue/test-utils'
import { apiMock, resetApiMock } from '@/__tests__/api-mock'
import { makeFood } from '@/__tests__/factories'
import type { Food } from '@/openapi'

vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { constructor() { return apiMock } },
    ResponseError: class extends Error {
        response: any
        constructor(r: any) { super('ResponseError'); this.response = r }
    },
}))

vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key: string) => key }),
    createI18n: vi.fn(() => ({ install: vi.fn() })),
}))

vi.mock('vuetify', () => ({
    useTheme: () => ({ change: vi.fn() }),
    createVuetify: vi.fn(() => ({ install: vi.fn() })),
}))

vi.mock('vue-router', () => ({
    useRouter: () => ({ push: vi.fn().mockResolvedValue(undefined) }),
}))

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({ value: false }),
}))

vi.mock('@vueuse/core', async () => {
    const { ref } = await import('vue')
    return {
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
        useTitle: () => ref(''),
    }
})

import { useModelEditorFunctions } from '@/composables/useModelEditorFunctions'

function mountWithComposable() {
    let composableResult: ReturnType<typeof useModelEditorFunctions<Food>>

    const emit = vi.fn()

    const Wrapper = defineComponent({
        setup() {
            composableResult = useModelEditorFunctions<Food>('Food', emit)
            return {}
        },
        template: '<div/>',
    })

    const pinia = createPinia()
    const wrapper = mount(Wrapper, {
        global: { plugins: [pinia] },
    })

    return { composable: composableResult!, emit, wrapper }
}

describe('useModelEditorFunctions', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetApiMock()
        apiMock.apiFoodRetrieve = vi.fn()
        apiMock.apiFoodUpdate = vi.fn()
        apiMock.apiFoodCreate = vi.fn()
        apiMock.apiFoodDestroy = vi.fn()
    })

    describe('setupState with direct item', () => {
        it('sets editingObj from provided item', async () => {
            const { composable } = mountWithComposable()
            const food = makeFood({ name: 'Butter' })

            await composable.setupState(food, undefined)

            expect(composable.editingObj.value.name).toBe('Butter')
            expect(composable.loading.value).toBe(false)
        })

        it('sets editingObjChanged to false after setup', async () => {
            const { composable } = mountWithComposable()

            // left over from the object the editor held before
            composable.editingObjChanged.value = true

            await composable.setupState(makeFood(), undefined)

            expect(composable.editingObjChanged.value).toBe(false)
        })
    })

    describe('setupState with new item', () => {
        it('applies item defaults when no item or id given', async () => {
            const { composable } = mountWithComposable()

            await composable.setupState(null, undefined, {
                itemDefaults: { name: 'Default' } as Food,
            })

            expect(composable.editingObj.value.name).toBe('Default')
        })
    })

    describe('changed state', () => {
        // the defaults are written into the new object in place, which must not count as an edit by the user
        it('is unchanged for a new object given defaults, until it is edited', async () => {
            const { composable } = mountWithComposable()

            await composable.setupState(null, undefined, { itemDefaults: { name: 'Butter', description: 'salted' } as any })
            await nextTick()
            await nextTick()
            expect(composable.editingObj.value).toMatchObject({ name: 'Butter', description: 'salted' })
            expect(composable.editingObjChanged.value).toBe(false)

            composable.editingObj.value.name = 'Cream'
            await nextTick()
            expect(composable.editingObjChanged.value).toBe(true)
        })

        it('is unchanged for a missing id that fell back to a new object with defaults', async () => {
            const { ResponseError } = await import('@/openapi')
            apiMock.apiFoodRetrieve.mockRejectedValue(new (ResponseError as any)({ status: 404 }))
            const { composable } = mountWithComposable()

            await composable.setupState(null, 999, { itemDefaults: { name: 'Default' } as Food })
            await nextTick()
            await nextTick()

            expect(composable.editingObj.value.name).toBe('Default')
            expect(composable.editingObjChanged.value).toBe(false)
        })

        it('is unchanged for an existing object until it is edited', async () => {
            const { composable } = mountWithComposable()

            await composable.setupState(makeFood({ name: 'Butter' }), undefined)
            await nextTick()
            await nextTick()
            expect(composable.editingObjChanged.value).toBe(false)

            composable.editingObj.value.name = 'Cream'
            await nextTick()
            expect(composable.editingObjChanged.value).toBe(true)
        })
    })

    describe('setupState with itemId', () => {
        it('fetches item from API', async () => {
            const food = makeFood({ id: 5, name: 'Cheese' })
            apiMock.apiFoodRetrieve.mockResolvedValue(food)

            const { composable } = mountWithComposable()

            await composable.setupState(null, 5)

            expect(composable.editingObj.value.name).toBe('Cheese')
            expect(composable.loading.value).toBe(false)
        })

        it('applies item defaults on a 404 (missing id) instead of leaving editingObj empty', async () => {
            const { ResponseError } = await import('@/openapi')
            apiMock.apiFoodRetrieve.mockRejectedValue(new (ResponseError as any)({ status: 404 }))

            const { composable } = mountWithComposable()

            await composable.setupState(null, 999, {
                itemDefaults: { name: 'Default' } as Food,
            })

            expect(composable.editingObj.value.name).toBe('Default')
            expect(composable.loading.value).toBe(false)
        })
    })

    describe('isUpdate', () => {
        it('returns true for existing items', async () => {
            const { composable } = mountWithComposable()
            await composable.setupState(makeFood({ id: 1 }), undefined)

            expect(composable.isUpdate()).toBe(true)
        })

        it('returns false for new items', async () => {
            const { composable } = mountWithComposable()
            await composable.setupState(null, undefined)

            expect(composable.isUpdate()).toBe(false)
        })
    })

    describe('saveObject', () => {
        it('calls update for existing objects and emits save', async () => {
            const updated = makeFood({ id: 1, name: 'Updated' })
            apiMock.apiFoodUpdate.mockResolvedValue(updated)

            const { composable, emit } = mountWithComposable()
            await composable.setupState(makeFood({ id: 1 }), undefined)
            const edited = composable.editingObj.value

            await composable.saveObject()

            expect(emit).toHaveBeenCalledWith('save', updated)
            expect(apiMock.apiFoodUpdate).toHaveBeenCalledTimes(1)
            expect(apiMock.apiFoodUpdate.mock.calls[0][0].id).toBe(1)
            expect(apiMock.apiFoodUpdate.mock.calls[0][0].food).toBe(edited)
            expect(apiMock.apiFoodCreate).not.toHaveBeenCalled()
            expect(composable.editingObj.value.name).toBe('Updated')
            expect(composable.loading.value).toBe(false)
        })

        it('calls create for new objects and emits create', async () => {
            const created = makeFood({ id: 99 })
            apiMock.apiFoodCreate.mockResolvedValue(created)

            const { composable, emit } = mountWithComposable()
            await composable.setupState(null, undefined)
            composable.editingObj.value.name = 'Typed'

            await composable.saveObject()

            expect(emit).toHaveBeenCalledWith('create', created)
            expect(apiMock.apiFoodCreate).toHaveBeenCalledTimes(1)
            expect(apiMock.apiFoodCreate.mock.calls[0][0].food.name).toBe('Typed')
            expect(apiMock.apiFoodUpdate).not.toHaveBeenCalled()
            expect(composable.editingObj.value.id).toBe(99)
            expect(composable.loading.value).toBe(false)
        })
    })

    describe('page-leave warning cleanup', () => {
        // feat-list-food-tc69: a double-click on the "+" create button opens then
        // immediately re-closes the dialog (see ModelListCreateButton's own fix),
        // but the editor's onMounted() unconditionally sets window.onbeforeunload
        // with no corresponding teardown. Once the editor unmounts, that handler
        // (closed over the now-destroyed instance's editingObjChanged ref) is
        // orphaned - the next hard navigation gets an unexplained "leave site?"
        // prompt even though no editing UI is on screen anymore.
        it('clears window.onbeforeunload when the editor unmounts', () => {
            const { wrapper } = mountWithComposable()
            expect(typeof window.onbeforeunload).toBe('function')

            wrapper.unmount()

            expect(window.onbeforeunload).toBeNull()
        })

        // A nested editor (e.g. a create dialog opened from inside another editor's page)
        // mounting on top of an outer editor overwrites window.onbeforeunload with its own
        // handler. Unmounting the nested editor must restore the OUTER editor's still-active
        // handler, not unconditionally null it out - the outer editor is still mounted and may
        // still have unsaved changes.
        it('restores the outer editor\'s warning when a nested editor unmounts, instead of clobbering it', () => {
            const outer = mountWithComposable()
            const outerHandler = window.onbeforeunload
            expect(typeof outerHandler).toBe('function')

            const inner = mountWithComposable()
            expect(window.onbeforeunload).not.toBe(outerHandler)

            inner.wrapper.unmount()
            expect(window.onbeforeunload).toBe(outerHandler)

            outer.wrapper.unmount()
            expect(window.onbeforeunload).toBeNull()
        })
    })

    describe('deleteObject', () => {
        it('calls destroy and emits delete', async () => {
            apiMock.apiFoodDestroy.mockResolvedValue(undefined)

            const { composable, emit } = mountWithComposable()
            await composable.setupState(makeFood({ id: 1 }), undefined)

            await composable.deleteObject()

            expect(emit).toHaveBeenCalledWith('delete', expect.any(Object))
            expect(apiMock.apiFoodDestroy).toHaveBeenCalledTimes(1)
            expect(apiMock.apiFoodDestroy).toHaveBeenCalledWith({ id: 1 })
            expect(emit).toHaveBeenCalledWith('delete', expect.objectContaining({ id: 1 }))
            expect(composable.editingObj.value).toEqual({})
            expect(composable.loading.value).toBe(false)
        })
    })

    // every editor repeated the same three things: set up on mount, set up again when the item or id it is given changes, and what to do for
    // its own fields. `initialize` is that once.
    describe('initialize', () => {
        function mountInitialized(props: Record<string, any>, options?: Record<string, any>) {
            let result: ReturnType<typeof useModelEditorFunctions<Food>>
            const wrapper = mount(defineComponent({
                setup() {
                    result = useModelEditorFunctions<Food>('Food', vi.fn())
                    result.initialize(props as any, options)
                    return {}
                },
                template: '<div/>',
            }), {global: {plugins: [createPinia()]}})
            return {result: result!, wrapper}
        }

        it('sets the editor up from the item it is given when it is mounted', async () => {
            const {result} = mountInitialized({item: makeFood({name: 'Butter'}), itemId: undefined})
            await nextTick()
            await nextTick()
            expect(result.editingObj.value.name).toBe('Butter')
            expect(result.loading.value).toBe(false)
        })

        it('sets the editor up again when the item it is given changes', async () => {
            const props = reactive({item: makeFood({name: 'Butter'}), itemId: undefined as number | undefined})
            const {result} = mountInitialized(props)
            await nextTick()
            props.item = makeFood({name: 'Cheese'})
            await nextTick()
            await nextTick()
            expect(result.editingObj.value.name).toBe('Cheese')
        })

        it('applies the item defaults to a new item', async () => {
            const {result} = mountInitialized({item: null, itemId: undefined, itemDefaults: {name: 'Preset'}})
            await nextTick()
            await nextTick()
            expect(result.editingObj.value.name).toBe('Preset')
        })

        it('passes the options of the editor on, for what its own fields need', async () => {
            const newItemFunction = vi.fn()
            mountInitialized({item: null, itemId: undefined}, {newItemFunction})
            await nextTick()
            await nextTick()
            expect(newItemFunction).toHaveBeenCalledTimes(1)
        })
    })

    // what every editor hands to ModelEditorBase: one object to bind instead of seven props and three handlers each time
    describe('editorBase', () => {
        it('follows the editor: loading, whether it is an update, whether it changed, its name and its object', async () => {
            const { composable } = mountWithComposable()
            const base = composable.editorBase
            expect(base.value.loading).toBe(true)

            await composable.setupState(makeFood({ id: 1, name: 'Butter' }), undefined)
            await nextTick()
            await nextTick()
            expect(base.value).toMatchObject({ loading: false, 'is-update': true, 'is-changed': false, 'object-name': composable.editingObjName() })
            expect(base.value['object-name']).toContain('Butter')
            expect(base.value['editing-object']).toBe(composable.editingObj.value)
            expect(base.value['model-class']).toBe(composable.modelClass.value)

            composable.editingObj.value.name = 'Cream'
            await nextTick()
            expect(base.value).toMatchObject({ 'is-changed': true, 'object-name': composable.editingObjName() })
            expect(base.value['object-name']).toContain('Cream')
        })

        it('is a new object with the model\'s New label until it has an id', async () => {
            const { composable } = mountWithComposable()

            await composable.setupState(null, undefined)

            expect(composable.editorBase.value['is-update']).toBe(false)
            expect(composable.editorBase.value['object-name']).toContain('New')
        })

        it('saves and deletes through the handlers it carries', async () => {
            apiMock.apiFoodUpdate.mockResolvedValue(makeFood({ id: 1 }))
            apiMock.apiFoodDestroy.mockResolvedValue(undefined)
            const { composable, emit } = mountWithComposable()
            await composable.setupState(makeFood({ id: 1 }), undefined)

            await composable.editorBase.value.onSave()
            expect(emit).toHaveBeenCalledWith('save', expect.any(Object))
            await composable.editorBase.value.onDelete()
            expect(emit).toHaveBeenCalledWith('delete', expect.any(Object))
        })

        it('closing tells the parent and clears the changed flag, so a reopened editor does not warn', async () => {
            const { composable, emit } = mountWithComposable()
            await composable.setupState(makeFood({ id: 1, name: 'Butter' }), undefined)
            await nextTick()
            await nextTick()
            composable.editingObj.value.name = 'Cream'
            await nextTick()
            expect(composable.editorBase.value['is-changed']).toBe(true)

            composable.editorBase.value.onClose()

            expect(emit).toHaveBeenCalledWith('close')
            expect(composable.editingObjChanged.value).toBe(false)
        })
    })
})
