/**
 * Regression coverage for ImageEditor.
 *
 * Tests that the component mounts without pulling cropperjs into the
 * initial bundle (characterization of the M-FE-3 lazy-import fix), and
 * that the file-input mode shows when no image source is provided.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'

// the mock factory runs only when something imports cropperjs
const {cropperLoaded, Cropper} = vi.hoisted(() => ({cropperLoaded: vi.fn(), Cropper: vi.fn()}))
vi.mock('cropperjs', () => {
    cropperLoaded()
    return {default: Cropper}
})

vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: vi.fn()}),
}))
vi.mock('@/stores/MessageStore', () => ({
    useMessageStore: () => ({addError: vi.fn(), addPreparedMessage: vi.fn()}),
    ErrorMessageType: {VALIDATION_ERROR: 'VALIDATION_ERROR'},
    PreparedMessage: {},
}))

import ImageEditor from '@/components/inputs/ImageEditor.vue'

function mountEditor(props: {imageSrc?: string | null, existingCropData?: Record<string, number> | null} = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(ImageEditor, {
        props,
        global: {
            plugins: [createPinia(), i18n],
            stubs: {
                CropImage: {name: 'CropImage', props: ['src', 'cropData'], template: '<div class="stub-crop-image"/>'},
            },
        },
    })
}

describe('ImageEditor', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('renders the file-input when no imageSrc is supplied', () => {
        const w = mountEditor()
        expect(w.find('.v-file-input').exists()).toBe(true)
    })

    it('does NOT eagerly load cropperjs on mount (M-FE-3 lazy-import)', async () => {
        mountEditor()
        await flushPromises()
        expect(cropperLoaded).not.toHaveBeenCalled()
    })

    it('accepts and forwards existingCropData prop to the crop preview', async () => {
        // a 200x100 image at the top left of the canvas
        const box = (width: number, height: number) => ({getBoundingClientRect: () => ({left: 0, top: 0, width, height})})
        const selection = {x: 0, y: 0, width: 0, height: 0, $change(x: number, y: number, width: number, height: number) {
            Object.assign(this, {x, y, width, height})
        }}
        Cropper.mockImplementation(function () {
            return {
                getCropperCanvas: () => box(200, 100),
                getCropperImage: () => ({...box(200, 100), $ready: () => Promise.resolve()}),
                getCropperSelection: () => selection,
                destroy: vi.fn(),
            }
        })
        const w = mountEditor({
            imageSrc: 'http://example.com/x.jpg',
            existingCropData: {x: 10, y: 20, width: 50, height: 50},
        })

        await w.find('img.cropper-image').trigger('load')
        await flushPromises()

        const previews = w.findAllComponents({name: 'CropImage'})
        expect(previews).toHaveLength(3)
        // the stored 100x50 crop, made square around its centre
        expect(previews[0].props('cropData')).toEqual({x: 22.5, y: 20, width: 25, height: 50})
    })
})
