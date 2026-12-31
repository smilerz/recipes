/**
 * Regression coverage for RecipeImageEditor.
 *
 * Smoke test: mounts with v-model:images, verifies the Crop title
 * binding (M-FE-6 regression — was $t('AdjustFocalPoint'), now $t('Crop')).
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'

vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: vi.fn()}),
}))
const {addError, addPreparedMessage} = vi.hoisted(() => ({addError: vi.fn(), addPreparedMessage: vi.fn()}))
vi.mock('@/stores/MessageStore', () => ({
    useMessageStore: () => ({addError, addPreparedMessage}),
    ErrorMessageType: {CREATE_ERROR: 'CREATE_ERROR', UPDATE_ERROR: 'UPDATE_ERROR', DELETE_ERROR: 'DELETE_ERROR', FETCH_ERROR: 'FETCH_ERROR'},
    PreparedMessage: {CREATE_SUCCESS: 'CREATE_SUCCESS', UPDATE_SUCCESS: 'UPDATE_SUCCESS'},
}))
const {patchRecipeImageMock, scrapeSourceImagesMock, createRecipeImageFromUrlMock, deleteRecipeImageMock} = vi.hoisted(() => ({
    patchRecipeImageMock: vi.fn(),
    scrapeSourceImagesMock: vi.fn(),
    createRecipeImageFromUrlMock: vi.fn(),
    deleteRecipeImageMock: vi.fn(),
}))
vi.mock('@/composables/useFileApi', () => ({
    useFileApi: () => ({
        createRecipeImage: vi.fn().mockResolvedValue({}),
        updateRecipeImageCropData: vi.fn().mockResolvedValue({}),
        deleteRecipeImage: deleteRecipeImageMock,
        patchRecipeImage: patchRecipeImageMock,
        scrapeSourceImages: scrapeSourceImagesMock,
        createRecipeImageFromUrl: createRecipeImageFromUrlMock,
    }),
}))

import RecipeImageEditor from '@/components/inputs/RecipeImageEditor.vue'
import DialogShell from '@/components/dialogs/DialogShell.vue'

function mountEditor(images: any[] = [], sourceUrl?: string | null) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Crop: 'Crop'}}, missingWarn: false, fallbackWarn: false})
    return mount(RecipeImageEditor, {
        props: {recipeId: 1, images, sourceUrl} as any,
        global: {
            plugins: [createPinia(), i18n],
            stubs: {
                VueDraggable: {template: '<div class="stub-draggable"><slot/></div>', props: ['modelValue']},
                ImageEditor: {template: '<div class="stub-image-editor"/>'},
                SourceImagePicker: {template: '<div class="stub-source-picker"/>', props: ['images', 'modelValue', 'showCoverBadge']},
            },
        },
    })
}

describe('RecipeImageEditor', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        patchRecipeImageMock.mockReset().mockResolvedValue({})
        deleteRecipeImageMock.mockReset().mockResolvedValue({})
    })

    it('mounts without error with empty images', () => {
        const w = mountEditor([])
        expect(w.text()).toContain('AddRecipePhotos')
        expect(w.find('.stub-draggable').exists()).toBe(false)
        expect(w.text()).not.toContain('ImportFromSource')
    })

    it('renders the VueDraggable stub when images are present', () => {
        const w = mountEditor([
            {id: 1, file: '/a.jpg', isPrimary: true, order: 0},
        ])
        expect(w.find('.stub-draggable').exists()).toBe(true)
        expect(w.findAll('.stub-draggable .text-truncate').map(n => n.text())).toEqual(['a.jpg'])
        expect(w.text()).not.toContain('AddRecipePhotos')
    })

    it('crop dialog title uses $t("Crop") — regression for M-FE-6', () => {
        const w = mountEditor()
        // the dialog is closed, so read the title it was given rather than the rendered DOM
        expect(w.findAllComponents(DialogShell).map(d => d.props('title'))).toContain('Crop')
    })

    // The set-primary and reorder paths must go through useFileApi
    // (patchRecipeImage), not a hand-rolled fetch with inline CSRF.
    it('setPrimary patches is_primary via patchRecipeImage and clears the others', async () => {
        patchRecipeImageMock.mockResolvedValue({id: 2, isPrimary: true})
        const imgs = [
            {id: 1, file: '/a.jpg', isPrimary: true, order: 0},
            {id: 2, file: '/b.jpg', isPrimary: false, order: 1},
        ]
        const w = mountEditor(imgs)

        await (w.vm as any).setPrimary(1)
        await flushPromises()

        expect(patchRecipeImageMock).toHaveBeenCalledWith(2, {is_primary: true})
        expect(imgs[0].isPrimary).toBe(false)
    })

    it('onReorder patches each image order via patchRecipeImage', async () => {
        const imgs = [
            {id: 10, file: '/a.jpg', isPrimary: true, order: 5},
            {id: 11, file: '/b.jpg', isPrimary: false, order: 9},
        ]
        const w = mountEditor(imgs)

        ;(w.vm as any).onReorder()
        await flushPromises()

        expect(patchRecipeImageMock).toHaveBeenCalledWith(10, {order: 0})
        expect(patchRecipeImageMock).toHaveBeenCalledWith(11, {order: 1})
    })

    it('removeImage asks for confirmation before deleting a persisted image', async () => {
        const imgs = [{id: 1, file: '/a.jpg', isPrimary: false, order: 0}]
        const w = mountEditor(imgs)
        ;(w.vm as any).confirmDialogRef = {open: vi.fn().mockResolvedValue(false)}

        await (w.vm as any).removeImage(0)
        await flushPromises()

        expect(deleteRecipeImageMock).not.toHaveBeenCalled()
    })

    it('removeImage deletes the image once the user confirms', async () => {
        const imgs = [{id: 1, file: '/a.jpg', isPrimary: false, order: 0}]
        const w = mountEditor(imgs)
        ;(w.vm as any).confirmDialogRef = {open: vi.fn().mockResolvedValue(true)}

        await (w.vm as any).removeImage(0)
        await flushPromises()

        expect(deleteRecipeImageMock).toHaveBeenCalledWith(1)
    })
})

describe('RecipeImageEditor — import from source', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        scrapeSourceImagesMock.mockReset()
        createRecipeImageFromUrlMock.mockReset()
    })

    it('offers source import only when the recipe has a sourceUrl', () => {
        expect((mountEditor([], undefined).vm as any).canImportFromSource).toBe(false)
        expect((mountEditor([], 'http://example.com/r').vm as any).canImportFromSource).toBe(true)
    })

    it('scrapes the source and hides images already in the gallery', async () => {
        scrapeSourceImagesMock.mockResolvedValue([
            'http://x/1.jpg', 'http://x/2.jpg', 'http://x/3.jpg',
        ])
        const w = mountEditor([{id: 1, file: 'http://x/2.jpg', isPrimary: true, order: 0}], 'http://source')

        await (w.vm as any).openSourceImport()
        await flushPromises()

        expect(scrapeSourceImagesMock).toHaveBeenCalledWith('http://source')
        // 2.jpg is already in the gallery -> deduped out
        expect((w.vm as any).sourceImages).toEqual(['http://x/1.jpg', 'http://x/3.jpg'])
    })

    it('creates a RecipeImage per selected source image and appends them to the gallery', async () => {
        createRecipeImageFromUrlMock
            .mockResolvedValueOnce({id: 10, file: 'http://x/1.jpg', isPrimary: false, order: 1})
            .mockResolvedValueOnce({id: 11, file: 'http://x/3.jpg', isPrimary: false, order: 2})
        const images = [{id: 1, file: 'http://x/2.jpg', isPrimary: true, order: 0}]
        const w = mountEditor(images, 'http://source')

        ;(w.vm as any).selectedSourceImages = ['http://x/1.jpg', 'http://x/3.jpg']
        await (w.vm as any).importSelectedSourceImages()
        await flushPromises()

        expect(createRecipeImageFromUrlMock).toHaveBeenCalledTimes(2)
        expect(createRecipeImageFromUrlMock.mock.calls[0]).toEqual([1, 'http://x/1.jpg'])
        expect(createRecipeImageFromUrlMock.mock.calls[1]).toEqual([1, 'http://x/3.jpg'])
        // appended (existing primary untouched)
        expect(images.map((i) => i.id)).toEqual([1, 10, 11])
    })

    it('removes already-imported URLs from the selection on partial failure, so retry does not re-create them', async () => {
        createRecipeImageFromUrlMock
            .mockResolvedValueOnce({id: 10, file: 'http://x/1.jpg', isPrimary: false, order: 1})
            .mockRejectedValueOnce(new Error('boom'))
        const images = [{id: 1, file: 'http://x/2.jpg', isPrimary: true, order: 0}]
        const w = mountEditor(images, 'http://source')

        ;(w.vm as any).selectedSourceImages = ['http://x/1.jpg', 'http://x/3.jpg']
        await (w.vm as any).importSelectedSourceImages()
        await flushPromises()

        // 1.jpg succeeded and must not remain selected (retry would re-create a duplicate);
        // 3.jpg failed and stays selected so retry re-attempts only it.
        expect((w.vm as any).selectedSourceImages).toEqual(['http://x/3.jpg'])
    })
})

describe('RecipeImageEditor failures and removal', () => {
    const images = () => [
        {id: 1, file: '/media/a.jpg', isPrimary: true, order: 0},
        {id: 2, file: '/media/b.jpg', isPrimary: false, order: 1},
    ]
    const failure = new Error('boom')

    beforeEach(() => {
        setActivePinia(createPinia())
        patchRecipeImageMock.mockReset().mockResolvedValue({})
        deleteRecipeImageMock.mockReset().mockResolvedValue({})
        scrapeSourceImagesMock.mockReset().mockResolvedValue([])
        createRecipeImageFromUrlMock.mockReset()
        addError.mockReset()
        addPreparedMessage.mockReset()
    })

    function mountConfirmed(imgs: any[], answer = true) {
        const w = mountEditor(imgs)
        const open = vi.fn().mockResolvedValue(answer)
        ;(w.vm as any).confirmDialogRef = {open}
        return {w, open}
    }
    const press = async (w: ReturnType<typeof mountEditor>, label: string, row: number) => {
        await w.findAll(`.stub-draggable button[aria-label="${label}"]`)[row].trigger('click')
        await flushPromises()
    }

    it('keeps an image whose delete failed, and says so', async () => {
        deleteRecipeImageMock.mockRejectedValue(failure)
        const imgs = images()
        const {w} = mountConfirmed(imgs)

        await press(w, 'Delete', 1)

        expect(imgs.map(i => i.id)).toEqual([1, 2])
        expect(addError.mock.calls).toEqual([['DELETE_ERROR', failure]])
        expect(addPreparedMessage).not.toHaveBeenCalled()
    })

    it('removes an image that was never saved without asking or calling the server', async () => {
        const imgs: any[] = [{file: '/media/new.jpg', isPrimary: false, order: 0}, ...images()]
        const {w, open} = mountConfirmed(imgs)

        await press(w, 'Delete', 0)

        expect(imgs.map(i => i.id)).toEqual([1, 2])
        expect(open).not.toHaveBeenCalled()
        expect(deleteRecipeImageMock).not.toHaveBeenCalled()
    })

    it('makes the next image primary when the primary one is deleted', async () => {
        patchRecipeImageMock.mockResolvedValue({id: 2, isPrimary: true})
        const imgs = images()
        const {w} = mountConfirmed(imgs)

        await press(w, 'Delete', 0)

        expect(deleteRecipeImageMock.mock.calls).toEqual([[1]])
        expect(patchRecipeImageMock.mock.calls).toEqual([[2, {is_primary: true}]])
        expect(imgs).toEqual([{id: 2, file: '/media/b.jpg', isPrimary: true, order: 1}])
    })

    it('leaves the primary image as it was when changing it fails', async () => {
        patchRecipeImageMock.mockRejectedValue(failure)
        const imgs = images()
        const w = mountEditor(imgs)

        await press(w, 'Primary', 1)

        expect(imgs.map(i => i.isPrimary)).toEqual([true, false])
        expect(addError.mock.calls).toEqual([['UPDATE_ERROR', failure]])
    })

    it('reports each image whose new position could not be saved', async () => {
        patchRecipeImageMock.mockRejectedValue(failure)
        const w = mountEditor(images())

        ;(w.vm as any).onReorder()
        await flushPromises()

        expect(addError.mock.calls).toEqual([['UPDATE_ERROR', failure], ['UPDATE_ERROR', failure]])
    })

    it('reports a source page that could not be read and closes the import dialog', async () => {
        scrapeSourceImagesMock.mockRejectedValue(failure)
        const w = mountEditor(images(), 'http://source')

        await (w.vm as any).openSourceImport()
        await flushPromises()

        expect(addError.mock.calls).toEqual([['FETCH_ERROR', failure]])
        expect(w.findAllComponents(DialogShell).find(d => d.props('title') === 'ImportFromSource')!.props('modelValue')).toBe(false)
    })

    it('reports a failed import as a failed create', async () => {
        createRecipeImageFromUrlMock.mockRejectedValue(failure)
        const w = mountEditor([], 'http://source')

        ;(w.vm as any).selectedSourceImages = ['http://x/1.jpg']
        await (w.vm as any).importSelectedSourceImages()

        expect(addError.mock.calls).toEqual([['CREATE_ERROR', failure]])
        expect(addPreparedMessage).not.toHaveBeenCalled()
    })

    it('imports nothing when nothing is selected', async () => {
        const imgs = images()
        const w = mountEditor(imgs, 'http://source')

        await (w.vm as any).importSelectedSourceImages()
        await flushPromises()

        expect(createRecipeImageFromUrlMock).not.toHaveBeenCalled()
        expect(addPreparedMessage).not.toHaveBeenCalled()
        expect(imgs).toHaveLength(2)
    })
})

describe('RecipeImageEditor delete question', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('names the picture it is about to delete', async () => {
        const w = mountEditor([{id: 1, file: '/media/a.jpg', isPrimary: true, order: 0}, {id: 2, file: '/media/b.jpg', isPrimary: false, order: 1}])
        const open = vi.fn().mockResolvedValue(false)
        ;(w.vm as any).confirmDialogRef = {open}

        await (w.vm as any).removeImage(1)

        expect(open.mock.calls).toEqual([[{
            title: 'Delete', message: 'DeleteConfirmQuestion', entries: [{text: 'b.jpg', subtext: 'Image'}],
            confirmLabel: 'Delete', confirmColor: 'error', confirmIcon: '$delete',
        }]])
    })
})
