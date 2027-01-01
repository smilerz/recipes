<template>
    <div @paste="onPaste">
        <!-- New image mode: file input (shown when no cropper active) -->
        <template v-if="!imageSrc && !cropperSrc">
            <v-file-input
                :label="$t('File')"
                v-model="selectedFile"
                @update:model-value="onFileSelected"
                :accept="acceptString"
                :hint="$t('PasteImageHint')"
                persistent-hint
            />
        </template>

        <!-- Cropper (shown for new image after selection, or for re-crop of existing) -->
        <div v-if="cropperSrc">
            <div class="cropper-container">
                <img ref="imgRef" :src="cropperSrc" class="cropper-image" @load="onImageLoad" />
            </div>

            <!-- Zoom controls -->
            <div class="d-flex align-center ga-2 mt-2">
                <v-tooltip :text="$t('ZoomOut')" location="bottom">
                    <template #activator="{ props: tp }">
                        <v-btn v-bind="tp" :aria-label="$t('ZoomOut')" :title="$t('ZoomOut')" icon="fa-solid fa-magnifying-glass-minus" size="small" variant="tonal" @click="zoom(-0.1)" />
                    </template>
                </v-tooltip>
                <v-tooltip :text="$t('ZoomIn')" location="bottom">
                    <template #activator="{ props: tp }">
                        <v-btn v-bind="tp" :aria-label="$t('ZoomIn')" :title="$t('ZoomIn')" icon="fa-solid fa-magnifying-glass-plus" size="small" variant="tonal" @click="zoom(0.1)" />
                    </template>
                </v-tooltip>
                <v-tooltip :text="$t('Reset')" location="bottom">
                    <template #activator="{ props: tp }">
                        <v-btn v-bind="tp" :aria-label="$t('Reset')" :title="$t('Reset')" icon="fa-solid fa-expand" size="small" variant="tonal" @click="resetZoom" />
                    </template>
                </v-tooltip>
            </div>

            <v-switch v-model="fitToFrame" :label="$t('FitToFrame')" density="compact" hide-details class="mt-2" />

            <!-- Live preview strip -->
            <div v-if="liveCropData" class="text-body-small text-disabled mt-3">{{ $t('Preview') }}</div>
            <div v-if="liveCropData" class="d-flex ga-3 mt-1 align-end">
                <div v-for="p in previewContexts" :key="p.label" class="text-center">
                    <crop-image class="preview-box"
                                :src="cropperSrc ?? ''"
                                :crop-data="liveCropData"
                                :width="p.previewWidth + 'px'"
                                :height="p.previewHeight + 'px'"
                                :force-crop="p.ratio === 1" />
                    <div class="text-body-small text-disabled mt-1">{{ p.label }}</div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from "vue"
// Import the type synchronously (erased at build time) so the cropperjs
// runtime chunk (~150KB) is only fetched when the editor actually mounts
// and calls ensureCropper(), instead of loading with every page that ships
// a RecipeImageEditor or UserFileField.
import type CropperType from "cropperjs"
import {ErrorMessageType, MessageType, useMessageStore} from "@/stores/MessageStore"
import {useI18n} from "vue-i18n"
import CropImage from "@/components/display/CropImage.vue"
import {centredSquare, constrainCropSelection, cropFromSelection, type CropSelection, type ImageBounds, initialCropSelection} from "@/utils/image_crop"
import type {CropData} from "@/openapi"

const props = withDefaults(defineProps<{
    imageSrc?: string | null
    allowedExtensions?: string[]
    existingCropData?: CropData | null
}>(), {
    imageSrc: null,
    allowedExtensions: () => ['.png', '.jpg', '.jpeg', '.gif', '.webp'],
    existingCropData: null,
})

const emit = defineEmits<{
    'file-selected': [file: File, cropData: CropData | null]
    'recrop': [cropData: CropData]
}>()

const {t} = useI18n()
// a bigger photo is refused; an accepted one is uploaded as it is
const MAX_PHOTO_BYTES = 20 * 1024 * 1024
// computed: the language file can arrive, or the language change, after this is set up
const previewContexts = computed(() => [
    {label: t('Card'), ratio: 16 / 9, previewWidth: 120, previewHeight: 68},
    {label: t('Banner'), ratio: 3 / 1, previewWidth: 150, previewHeight: 50},
    {label: t('Square'), ratio: 1, previewWidth: 64, previewHeight: 64},
])
const imgRef = ref<HTMLImageElement | null>(null)
const cropperInstance = ref<CropperType | null>(null)
let CropperCtor: typeof CropperType | null = null

async function ensureCropper(): Promise<typeof CropperType> {
    if (!CropperCtor) {
        CropperCtor = (await import("cropperjs")).default
    }
    return CropperCtor
}
const cropperSrc = ref<string | null>(props.imageSrc ?? null)
const selectedFile = ref<File | null>(null)
const liveCropData = ref<CropData | null>(null)
const fitToFrame = ref(false)
let changeObserverRaf = 0
let lastSelectionKey = ''

const acceptString = computed(() => props.allowedExtensions.join(','))

watch(() => props.imageSrc, (src) => {
    destroyCropper()
    cropperSrc.value = src ?? null
})

onBeforeUnmount(() => {
    destroyCropper()
})

function destroyCropper() {
    if (changeObserverRaf) {
        cancelAnimationFrame(changeObserverRaf)
        changeObserverRaf = 0
    }
    if (cropperInstance.value) {
        cropperInstance.value.destroy()
        cropperInstance.value = null
    }
    liveCropData.value = null
    lastSelectionKey = ''
}

async function onImageLoad() {
    if (!imgRef.value) return
    destroyCropper()

    const Ctor = await ensureCropper()
    if (!imgRef.value) return  // unmounted while loading cropperjs
    cropperInstance.value = new Ctor(imgRef.value, {})

    const cropperImage = cropperInstance.value.getCropperImage()
    if (!cropperImage) return

    cropperImage.$ready().then(() => {
        const selection = cropperInstance.value?.getCropperSelection()
        if (!selection) return

        selection.aspectRatio = 1
        fitToFrame.value = !!props.existingCropData?.['fit']

        const imgBounds = getImageBounds()
        if (imgBounds && imgBounds.w > 0 && imgBounds.h > 0) {
            select(selection, initialCropSelection(props.existingCropData, imgBounds))
        }

        updateLivePreview()
        startSelectionObserver()
    })
}

function getImageBounds(): ImageBounds | null {
    const canvas = cropperInstance.value?.getCropperCanvas()
    const cropperImage = cropperInstance.value?.getCropperImage()
    if (!canvas || !cropperImage) return null
    const canvasRect = canvas.getBoundingClientRect()
    const imageRect = cropperImage.getBoundingClientRect()
    return {
        x: imageRect.left - canvasRect.left,
        y: imageRect.top - canvasRect.top,
        w: imageRect.width,
        h: imageRect.height,
    }
}

function select(selection: {$change: (x: number, y: number, width: number, height: number) => unknown}, to: CropSelection) {
    selection.$change(to.x, to.y, to.width, to.height)
}

/**
 * Poll the selection position via rAF. Cropperjs v2 dispatches change events
 * on the canvas element (not the selection), and the event detail doesn't
 * reliably bubble to Vue event listeners. Polling is cheap (~0.1ms per frame)
 * and guarantees the preview always reflects the current selection.
 */
function startSelectionObserver() {
    function tick() {
        const selection = cropperInstance.value?.getCropperSelection()
        if (!selection) return

        // cropperjs only keeps the selection square; the rest of the limits are ours
        const bounds = getImageBounds()
        if (bounds && bounds.w > 0 && bounds.h > 0) {
            const constrained = constrainCropSelection(selection, bounds)
            if (constrained) select(selection, constrained)
        }

        const key = `${selection.x},${selection.y},${selection.width},${selection.height}`
        if (key !== lastSelectionKey) {
            lastSelectionKey = key
            updateLivePreview()
        }
        changeObserverRaf = requestAnimationFrame(tick)
    }
    changeObserverRaf = requestAnimationFrame(tick)
}

function updateLivePreview() {
    const data = extractCropData()
    if (data && fitToFrame.value) data['fit'] = true
    liveCropData.value = data
}

watch(fitToFrame, () => updateLivePreview())

function zoom(delta: number) {
    const cropperImage = cropperInstance.value?.getCropperImage()
    if (cropperImage) {
        cropperImage.$zoom(delta)
    }
}

function resetZoom() {
    const cropperImage = cropperInstance.value?.getCropperImage()
    if (cropperImage) {
        cropperImage.$center('contain')
    }
    // Reset selection to max centered square
    const selection = cropperInstance.value?.getCropperSelection()
    if (selection) {
        // Wait a frame for the image to re-center before computing bounds
        requestAnimationFrame(() => {
            const imgBounds = getImageBounds()
            if (imgBounds && imgBounds.w > 0 && imgBounds.h > 0) {
                select(selection, centredSquare(imgBounds))
            }
        })
    }
}

function onFileSelected(value: File[] | File | null) {
    const file = Array.isArray(value) ? value[0] : value
    if (file?.type?.startsWith('image/') && file.size > MAX_PHOTO_BYTES) {
        useMessageStore().addMessage(MessageType.ERROR, t('ImageTooLarge'), 7000)
        // what was chosen before stays; only the file input's own binding of the refused file goes
        if (selectedFile.value === file) selectedFile.value = null
        return
    }
    selectedFile.value = file ?? null
    if (!file) {
        cropperSrc.value = null
        return
    }
    const lower = file.name.toLowerCase()
    if (!props.allowedExtensions.some(ext => lower.endsWith(ext))) {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, t('FileTypeNotAllowed'))
        selectedFile.value = null
        return
    }
    if (file.type?.startsWith('image/')) {
        const reader = new FileReader()
        reader.onload = (e) => {
            cropperSrc.value = e.target?.result as string
        }
        reader.onerror = () => {
            useMessageStore().addError(ErrorMessageType.CREATE_ERROR, reader.error)
            selectedFile.value = null
            cropperSrc.value = props.imageSrc ?? null
        }
        reader.readAsDataURL(file)
    } else {
        cropperSrc.value = null
        emit('file-selected', file, null)
    }
}

function onPaste(event: ClipboardEvent) {
    const files = event.clipboardData?.files
    if (!files || files.length === 0) return
    const file = files[0]
    if (!file.type?.startsWith('image/')) return
    event.preventDefault()
    onFileSelected(file)
}

function extractCropData(): CropData | null {
    const selection = cropperInstance.value?.getCropperSelection()
    if (!selection) return null

    // Use image bounds (not canvas) so percentages are relative to the actual image
    const bounds = getImageBounds()
    if (!bounds || bounds.w <= 0 || bounds.h <= 0) return null

    const snapped = cropFromSelection(selection, bounds)
    return {
        ...snapped,
        ...(fitToFrame.value ? {fit: true} : {}),
    }
}

function confirm() {
    const cropData = extractCropData()
    if (props.imageSrc) {
        if (cropData) {
            emit('recrop', cropData)
        }
    } else if (selectedFile.value) {
        emit('file-selected', selectedFile.value, cropData)
    }
}

function reset() {
    destroyCropper()
    selectedFile.value = null
    cropperSrc.value = props.imageSrc ?? null
}

function getFile(): File | null {
    return selectedFile.value
}

defineExpose({ confirm, reset, extractCropData, getFile, selectedFile })
</script>

<style scoped>
.cropper-container {
    height: 50vh;
    border-radius: 8px;
    border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
    overflow: hidden;
}

.cropper-container :deep(cropper-canvas) {
    width: 100%;
    height: 100%;
}

.cropper-image {
    max-width: 100%;
    max-height: 100%;
    display: block;
}

.preview-box {
    border-radius: 4px;
    overflow: hidden;
    border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
    background-color: rgb(var(--v-theme-surface));
}
</style>
