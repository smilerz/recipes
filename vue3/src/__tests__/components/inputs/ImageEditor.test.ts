/**
 * Regression coverage for ImageEditor.
 *
 * Tests that the component mounts without pulling cropperjs into the
 * initial bundle (characterization of the M-FE-3 lazy-import fix), and
 * that the file-input mode shows when no image source is provided.
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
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
const {addError, addMessage} = vi.hoisted(() => ({addError: vi.fn(), addMessage: vi.fn()}))
vi.mock('@/stores/MessageStore', () => ({
    useMessageStore: () => ({addError, addMessage, addPreparedMessage: vi.fn()}),
    MessageType: {ERROR: 'error'},
    ErrorMessageType: {VALIDATION_ERROR: 'VALIDATION_ERROR', CREATE_ERROR: 'CREATE_ERROR'},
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

describe('ImageEditor picking, pasting and cropping a file', () => {
    let w: ReturnType<typeof mountEditor>
    const zoomSpy = vi.fn()
    const centerSpy = vi.fn()

    beforeEach(() => {
        setActivePinia(createPinia())
        addError.mockReset()
        addMessage.mockReset()
        zoomSpy.mockReset()
        centerSpy.mockReset()
        // a 200x100 image at the top left of the canvas
        const box = (width: number, height: number) => ({getBoundingClientRect: () => ({left: 0, top: 0, width, height})})
        const selection = {x: 0, y: 0, width: 0, height: 0, $change(x: number, y: number, width: number, height: number) {
            Object.assign(this, {x, y, width, height})
        }}
        Cropper.mockReset().mockImplementation(function () {
            return {
                getCropperCanvas: () => box(200, 100),
                getCropperImage: () => ({...box(200, 100), $ready: () => Promise.resolve(), $zoom: zoomSpy, $center: centerSpy}),
                getCropperSelection: () => selection,
                destroy: vi.fn(),
            }
        })
    })
    afterEach(() => w.unmount())

    const photo = () => new File(['pixels'], 'Photo.PNG', {type: 'image/png'})
    function paste(files: File[]) {
        const event = new Event('paste', {bubbles: true, cancelable: true})
        Object.defineProperty(event, 'clipboardData', {value: {files}})
        w.element.dispatchEvent(event)
        return event
    }
    const image = () => w.find('img.cropper-image')
    async function loaded() {
        await vi.waitFor(() => expect(image().exists()).toBe(true))
        await image().trigger('load')
        await flushPromises()
    }
    const api = () => w.vm as any

    it('takes a pasted picture: shows it in the cropper with a centred square and hands file and crop to the caller', async () => {
        w = mountEditor()
        const file = photo()

        const event = paste([file])
        await loaded()

        expect(event.defaultPrevented).toBe(true)
        expect(image().attributes('src')).toBe(`data:image/png;base64,${btoa('pixels')}`)
        expect(w.find('.v-file-input').exists()).toBe(false)
        expect(api().getFile()).toBe(file)
        api().confirm()
        expect(w.emitted('file-selected')).toEqual([[file, {x: 25, y: 0, width: 50, height: 100}]])
    })

    it('leaves a paste without a picture alone', () => {
        w = mountEditor()

        const event = paste([new File(['a'], 'notes.txt', {type: 'text/plain'})])

        expect(event.defaultPrevented).toBe(false)
        expect(api().getFile()).toBeNull()
        expect(addError).not.toHaveBeenCalled()
    })

    it('refuses a file type that is not allowed', async () => {
        w = mountEditor()

        w.findComponent({name: 'VFileInput'}).vm.$emit('update:modelValue', new File(['a'], 'virus.exe', {type: 'image/png'}))
        await flushPromises()

        expect(addError.mock.calls).toEqual([['CREATE_ERROR', 'FileTypeNotAllowed']])
        expect(api().getFile()).toBeNull()
        expect(image().exists()).toBe(false)
        expect(w.emitted('file-selected')).toBeUndefined()
    })

    it('hands an allowed file that is no picture straight to the caller, without a cropper', async () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        w = mount(ImageEditor, {props: {allowedExtensions: ['.pdf']}, global: {plugins: [createPinia(), i18n]}}) as any
        const file = new File(['a'], 'menu.pdf', {type: 'application/pdf'})

        w.findComponent({name: 'VFileInput'}).vm.$emit('update:modelValue', [file])
        await flushPromises()

        expect(w.emitted('file-selected')).toEqual([[file, null]])
        expect(image().exists()).toBe(false)
        expect(w.get('input[type="file"]').attributes('accept')).toBe('.pdf')
    })

    it('says so when the picked picture cannot be read, and keeps nothing of it', async () => {
        const unreadable = new Error('unreadable')
        vi.stubGlobal('FileReader', class {
            error = unreadable
            onerror?: () => void
            readAsDataURL() { this.onerror?.() }
        })
        w = mountEditor()

        paste([photo()])
        await flushPromises()
        vi.unstubAllGlobals()

        expect(addError.mock.calls).toEqual([['CREATE_ERROR', unreadable]])
        expect(api().getFile()).toBeNull()
        expect(image().exists()).toBe(false)
    })

    const sized = (bytes: number) => Object.defineProperty(photo(), 'size', {value: bytes}) as File
    const LIMIT = 20 * 1024 * 1024

    it.each(['picked', 'pasted'])('rejects a %s photo over 20 MB with a message', async (how) => {
        w = mountEditor()
        const file = sized(LIMIT + 1)

        if (how === 'pasted') paste([file])
        else w.findComponent({name: 'VFileInput'}).vm.$emit('update:modelValue', file)
        await flushPromises()

        expect(addMessage.mock.calls).toEqual([['error', 'ImageTooLarge', 7000]])
        expect(api().getFile()).toBeNull()
        expect(image().exists()).toBe(false)
        expect(w.emitted('file-selected')).toBeUndefined()
    })

    it('keeps the photo already chosen when one over 20 MB is pasted on top of it', async () => {
        w = mountEditor()
        const first = photo()
        paste([first])
        await loaded()

        paste([sized(LIMIT + 1)])
        await flushPromises()

        expect(addMessage.mock.calls).toEqual([['error', 'ImageTooLarge', 7000]])
        expect(api().getFile()).toBe(first)
        expect(image().exists()).toBe(true)
    })

    it('keeps a photo of exactly 20 MB as it is', async () => {
        w = mountEditor()
        const file = sized(LIMIT)

        paste([file])
        await loaded()

        expect(addMessage).not.toHaveBeenCalled()
        expect(api().getFile()).toBe(file)
    })

    it('forgets the picked picture on reset', async () => {
        w = mountEditor()
        paste([photo()])
        await loaded()

        api().reset()
        await flushPromises()

        expect(w.find('.v-file-input').exists()).toBe(true)
        expect(image().exists()).toBe(false)
        expect(api().getFile()).toBeNull()
        expect(api().extractCropData()).toBeNull()
    })

    it('reports a new crop of an existing image as a recrop', async () => {
        w = mountEditor({imageSrc: 'http://x/a.jpg'})
        await loaded()

        api().confirm()

        expect(w.emitted('recrop')).toEqual([[{x: 25, y: 0, width: 50, height: 100}]])
        expect(w.emitted('file-selected')).toBeUndefined()
    })

    it('marks the crop as fitted to the frame when that is switched on', async () => {
        w = mountEditor({imageSrc: 'http://x/a.jpg'})
        await loaded()

        await w.find('.v-switch input').setValue(true)

        expect(api().extractCropData()).toEqual({x: 25, y: 0, width: 50, height: 100, fit: true})
        expect(w.findComponent({name: 'CropImage'}).props('cropData')).toMatchObject({fit: true})
    })

    it('zooms out and in by a tenth and re-centres the picture', async () => {
        w = mountEditor({imageSrc: 'http://x/a.jpg'})
        await loaded()

        await w.get('[aria-label="ZoomOut"]').trigger('click')
        await w.get('[aria-label="ZoomIn"]').trigger('click')
        await w.get('[aria-label="Reset"]').trigger('click')

        expect(zoomSpy.mock.calls).toEqual([[-0.1], [0.1]])
        expect(centerSpy.mock.calls).toEqual([['contain']])
    })
})

// Regression coverage (not test-first): the limits the crop square is held to, on a 200x100 picture at the top left of the canvas
describe('ImageEditor crop geometry', () => {
    let w: ReturnType<typeof mountEditor>
    let frames: FrameRequestCallback[]
    const selection = {x: 0, y: 0, width: 0, height: 0, $change(x: number, y: number, width: number, height: number) {
        Object.assign(this, {x, y, width, height})
    }}
    const current = () => [selection.x, selection.y, selection.width, selection.height]
    const nextFrame = () => frames.splice(0).forEach(callback => callback(0))

    beforeEach(() => {
        setActivePinia(createPinia())
        frames = []
        vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
        vi.stubGlobal('cancelAnimationFrame', () => {})
        const box = (width: number, height: number) => ({getBoundingClientRect: () => ({left: 0, top: 0, width, height})})
        Cropper.mockReset().mockImplementation(function () {
            return {
                getCropperCanvas: () => box(200, 100),
                getCropperImage: () => ({...box(200, 100), $ready: () => Promise.resolve(), $center: vi.fn()}),
                getCropperSelection: () => selection,
                destroy: vi.fn(),
            }
        })
    })
    afterEach(() => {
        w.unmount()
        vi.unstubAllGlobals()
    })

    async function loaded(existingCropData: Record<string, number> | null = null) {
        w = mountEditor({imageSrc: 'http://x/a.jpg', existingCropData})
        await w.find('img.cropper-image').trigger('load')
        await flushPromises()
    }

    it.each([
        ['too small to be a crop', {x: 5, y: 5, width: 10, height: 50}, [50, 0, 100, 100]],
        ['wider than it is high', {x: 0, y: 0, width: 50, height: 50}, [25, 0, 50, 50]],
        ['higher than it is wide', {x: 0, y: 0, width: 25, height: 80}, [0, 15, 50, 50]],
    ])('starts from a stored crop that is %s', async (_name, crop, expected) => {
        await loaded(crop)

        expect(current()).toEqual(expected)
    })

    it.each([
        ['grows a tiny square and keeps it on the picture', [-50, -50, 5, 5], [0, 0, 10, 10]],
        ['caps a square at the longer side, leaving it free over the shorter one', [40, -60, 500, 500], [0, -60, 200, 200]],
        ['makes a rectangle square around its centre', [10, 10, 80, 40], [30, 10, 40, 40]],
        ['pulls a square back from the far edges', [190, 90, 20, 20], [180, 80, 20, 20]],
        ['holds only the longer side when the square is higher than the picture', [120, -20, 150, 150], [50, -20, 150, 150]],
        ['leaves a square within half a pixel of square alone', [10, 10, 50, 50.5], [10, 10, 50, 50.5]],
    ])('%s', async (_name, [x, y, width, height], expected) => {
        await loaded()
        Object.assign(selection, {x, y, width, height})

        nextFrame()

        expect(current()).toEqual(expected)
    })

    it('selects the largest centred square again on reset', async () => {
        await loaded()
        Object.assign(selection, {x: 0, y: 0, width: 20, height: 20})

        await w.get('[aria-label="Reset"]').trigger('click')
        nextFrame()

        expect(current()).toEqual([50, 0, 100, 100])
    })
})
