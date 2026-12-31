/**
 * The three dialogs of the recipe image editor: add an image, import images from the recipe's source, and crop an image.
 * Whichever way the add-image dialog is closed (its close button, Cancel, Escape, a click outside), the uploader starts empty next time.
 * The rest is regression coverage (written after the dialogs moved onto DialogShell, not test-first).
 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'

vi.mock('vue-router', () => ({useRoute: () => ({query: {}}), useRouter: () => ({push: vi.fn()})}))
const {addError} = vi.hoisted(() => ({addError: vi.fn()}))
vi.mock('@/stores/MessageStore', () => ({
    useMessageStore: () => ({addError, addPreparedMessage: vi.fn()}),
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

    it('shows the add-image dialog with Save and Cancel, and Cancel closes it', async () => {
        const w = mountEditor()
        ;(w.vm as any).showUpload = true
        await flushPromises()
        const dialog = opened(w, 'add_image')!

        expect(dialog.find('.stub-image-editor').exists()).toBe(true)
        expect(button(dialog, 'Save')).toBeDefined()

        await button(dialog, 'Cancel').trigger('click')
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

        await button(dialog, 'Cancel').trigger('click')
        await flushPromises()
        expect(opened(w, 'ImportFromSource')).toBeUndefined()
    })

    it('shows the crop dialog with its editor and closes it from Cancel', async () => {
        const w = mountEditor()
        ;(w.vm as any).cropDialog = true
        await flushPromises()
        const dialog = opened(w, 'Crop')!

        expect(dialog.find('.stub-image-editor').exists()).toBe(true)
        expect(button(dialog, 'Save')).toBeDefined()

        await button(dialog, 'Cancel').trigger('click')
        await flushPromises()
        expect(opened(w, 'Crop')).toBeUndefined()
    })
})

describe('RecipeImageEditor dialogs: saving', () => {
    const existing = () => ({id: 8, file: '/media/a.jpg', isPrimary: true, order: 0, cropData: {x: 3, y: 4, width: 50, height: 50}})

    beforeEach(() => {
        setActivePinia(createPinia())
        addError.mockReset()
        createRecipeImageMock.mockReset().mockResolvedValue({id: 5, file: '/media/new.png', isPrimary: false, order: 1})
        updateCropMock.mockReset().mockResolvedValue({cropData: {x: 1}})
        importMock.mockReset().mockResolvedValue({id: 9, file: 'http://x/1.jpg', isPrimary: false, order: 1})
    })

    function mountWith(images: any[]) {
        const w = mountEditor()
        return w.setProps({images} as any).then(() => w)
    }
    async function save(w: ReturnType<typeof mountEditor>, title: string) {
        await button(opened(w, title)!, 'Save').trigger('click')
        await flushPromises()
    }

    it.each([
        ['the first image as the primary one', [], true, 0],
        ['a further image behind the others', [existing()], false, 1],
    ])('uploads %s, with its crop, and closes the dialog', async (_what, images: any[], primary, order) => {
        const w = await mountWith(images)
        ;(w.vm as any).showUpload = true
        await flushPromises()

        await save(w, 'add_image')

        expect(createRecipeImageMock.mock.calls).toEqual([[1, expect.any(File), {x: 1}, primary, order]])
        expect(images.at(-1)).toMatchObject({id: 5})
        expect(opened(w, 'add_image')).toBeUndefined()
    })

    it('keeps the add-image dialog open with the file when the upload fails', async () => {
        const failure = new Error('boom')
        createRecipeImageMock.mockRejectedValue(failure)
        const images: any[] = []
        const w = await mountWith(images)
        ;(w.vm as any).showUpload = true
        await flushPromises()
        resetSpy.mockClear()

        await save(w, 'add_image')

        expect(addError.mock.calls).toEqual([['CREATE_ERROR', failure]])
        expect(images).toHaveLength(0)
        expect(opened(w, 'add_image')).toBeDefined()
        expect(resetSpy).not.toHaveBeenCalled()
    })

    it('opens the crop dialog on the image of its row with the stored crop, and saves the new one', async () => {
        const other = {id: 7, file: '/media/z.jpg', isPrimary: false, order: 0, cropData: null}
        const images = [other, existing()]
        const w = await mountWith(images)

        await w.findAll('button[aria-label="Crop"]')[1].trigger('click')
        await flushPromises()
        const editor = w.findComponent(ImageEditorStub)
        expect(editor.props('imageSrc')).toBe('/media/a.jpg')
        expect(editor.props('existingCropData')).toEqual({x: 3, y: 4, width: 50, height: 50})

        await save(w, 'Crop')

        expect(updateCropMock.mock.calls).toEqual([[8, {x: 1}]])
        expect(images[1].cropData).toEqual({x: 1})
        expect(images[0].cropData).toBeNull()
        expect(opened(w, 'Crop')).toBeUndefined()
    })

    it('keeps the crop dialog open when saving the crop fails', async () => {
        const failure = new Error('boom')
        updateCropMock.mockRejectedValue(failure)
        const images = [existing()]
        const w = await mountWith(images)
        await w.find('button[aria-label="Crop"]').trigger('click')
        await flushPromises()

        await save(w, 'Crop')

        expect(addError.mock.calls).toEqual([['UPDATE_ERROR', failure]])
        expect(images[0].cropData).toEqual({x: 3, y: 4, width: 50, height: 50})
        expect(opened(w, 'Crop')).toBeDefined()
    })

    it('imports the picked source image from Save and closes the dialog', async () => {
        const images = [existing()]
        const w = await mountWith(images)
        await (w.vm as any).openSourceImport()
        await flushPromises()

        ;(w.findComponent('.stub-source-picker') as any).vm.$emit('update:modelValue', ['http://x/1.jpg'])
        await flushPromises()
        expect(button(opened(w, 'ImportFromSource')!, 'Save').attributes('disabled')).toBeUndefined()
        await save(w, 'ImportFromSource')

        expect(importMock.mock.calls).toEqual([[1, 'http://x/1.jpg']])
        expect(images.map(i => i.id)).toEqual([8, 9])
        expect(opened(w, 'ImportFromSource')).toBeUndefined()
    })
})
