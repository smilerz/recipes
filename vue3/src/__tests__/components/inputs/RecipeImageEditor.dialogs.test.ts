/**
 * The three dialogs of the recipe image editor: add an image, import images from the recipe's source, and crop an image.
 * Whichever way the add-image dialog is closed (its close button, Escape, a click outside), the uploader starts empty next time.
 * The rest is regression coverage (written after the dialogs moved onto DialogShell, not test-first).
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'

vi.mock('vue-router', () => ({useRoute: () => ({query: {}}), useRouter: () => ({push: vi.fn()})}))
vi.mock('@/stores/MessageStore', () => ({
    useMessageStore: () => ({addError: vi.fn(), addPreparedMessage: vi.fn()}),
    ErrorMessageType: {CREATE_ERROR: 'CREATE_ERROR', UPDATE_ERROR: 'UPDATE_ERROR', DELETE_ERROR: 'DELETE_ERROR'},
    PreparedMessage: {CREATE_SUCCESS: 'CREATE_SUCCESS', UPDATE_SUCCESS: 'UPDATE_SUCCESS'},
}))
const {createRecipeImageMock, updateCropMock, importMock} = vi.hoisted(() => ({
    createRecipeImageMock: vi.fn(),
    updateCropMock: vi.fn(),
    importMock: vi.fn(),
}))
vi.mock('@/composables/useFileApi', () => ({
    useFileApi: () => ({
        createRecipeImage: createRecipeImageMock,
        updateRecipeImageCropData: updateCropMock,
        deleteRecipeImage: vi.fn().mockResolvedValue({}),
        patchRecipeImage: vi.fn().mockResolvedValue({}),
        scrapeSourceImages: vi.fn().mockResolvedValue(['http://x/1.jpg']),
        createRecipeImageFromUrl: importMock,
    }),
}))

import RecipeImageEditor from '@/components/inputs/RecipeImageEditor.vue'

// shows its content only while open, like the real dialog (which teleports it)
const DialogStub = defineComponent({
    inheritAttrs: false,
    props: ['modelValue'],
    setup(props, {slots}) { return () => h('div', {class: 'dialog-stub'}, props.modelValue ? slots.default?.() : []) },
})
const resetSpy = vi.fn()
const ImageEditorStub = defineComponent({
    props: ['imageSrc', 'existingCropData'],
    setup(_, {expose}) {
        expose({reset: resetSpy, selectedFile: new File(['x'], 'x.png'), extractCropData: () => ({x: 1})})
        return () => h('div', {class: 'stub-image-editor'})
    },
})

function mountEditor(sourceUrl: string | null = 'http://source') {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(RecipeImageEditor, {
        props: {recipeId: 1, images: [], sourceUrl} as any,
        global: {
            plugins: [createPinia(), i18n],
            stubs: {
                VDialog: DialogStub,
                VueDraggable: {template: '<div><slot/></div>', props: ['modelValue']},
                ImageEditor: ImageEditorStub,
                SourceImagePicker: {template: '<div class="stub-source-picker"/>', props: ['images', 'modelValue', 'showCoverBadge']},
            },
        },
    })
}

const dialogs = (w: ReturnType<typeof mountEditor>) => w.findAll('.dialog-stub')
const opened = (w: ReturnType<typeof mountEditor>, title: string) => dialogs(w).find(d => d.text().includes(title))
const button = (root: any, text: string) => root.findAll('button').find((b: any) => b.text().trim() === text)

describe('RecipeImageEditor dialogs', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        resetSpy.mockClear()
        createRecipeImageMock.mockReset().mockResolvedValue({id: 5, file: 'http://x/new.png', isPrimary: false, order: 0})
        updateCropMock.mockReset().mockResolvedValue({})
        importMock.mockReset().mockResolvedValue({})
    })

    it('empties the uploader whichever way the add-image dialog is closed', async () => {
        const w = mountEditor()
        ;(w.vm as any).showUpload = true
        await flushPromises()
        expect(opened(w, 'add_image')).toBeDefined()

        // Escape and a click outside close the dialog by changing its state, not through a button
        ;(w.vm as any).showUpload = false
        await flushPromises()

        expect(resetSpy).toHaveBeenCalled()
    })

    it('shows the add-image dialog with Save and no Cancel, and its close button closes it', async () => {
        const w = mountEditor()
        ;(w.vm as any).showUpload = true
        await flushPromises()
        const dialog = opened(w, 'add_image')!

        expect(dialog.find('.stub-image-editor').exists()).toBe(true)
        expect(button(dialog, 'Save')).toBeDefined()
        expect(button(dialog, 'Cancel')).toBeUndefined()

        await dialog.get('.v-card-title button').trigger('click')
        await flushPromises()

        expect(opened(w, 'add_image')).toBeUndefined()
    })

    it('shows the import-from-source dialog, with Save disabled until an image is chosen', async () => {
        const w = mountEditor('http://source')
        await (w.vm as any).openSourceImport()
        await flushPromises()
        const dialog = opened(w, 'ImportFromSource')!

        expect(dialog.find('.stub-source-picker').exists()).toBe(true)
        expect(button(dialog, 'Save').attributes('disabled')).toBeDefined()

        await dialog.get('.v-card-title button').trigger('click')
        await flushPromises()
        expect(opened(w, 'ImportFromSource')).toBeUndefined()
    })

    it('shows the crop dialog with its editor and closes it from its close button', async () => {
        const w = mountEditor()
        ;(w.vm as any).cropDialog = true
        await flushPromises()
        const dialog = opened(w, 'Crop')!

        expect(dialog.find('.stub-image-editor').exists()).toBe(true)
        expect(button(dialog, 'Save')).toBeDefined()

        await dialog.get('.v-card-title button').trigger('click')
        await flushPromises()
        expect(opened(w, 'Crop')).toBeUndefined()
    })
})
