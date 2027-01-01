import type { CropData } from '@/openapi'
import { cssUrl } from '@/utils/url_utils'

/**
 * Computes an object-position string from UserFile.cropData for use with
 * Vuetify's v-img :position prop. The focal point is the center of the
 * crop region, which keeps the subject visible when object-fit: cover
 * fills a smaller container.
 *
 * Returns undefined when cropData is null/undefined (no-op for Vuetify).
 */
export function cropPosition(cropData: CropData | null | undefined): string | undefined {
    if (!cropData) return undefined
    const x = cropData['x']
    const y = cropData['y']
    const w = cropData['width']
    const h = cropData['height']
    if (x == null || y == null || w == null || h == null) return undefined
    const focalX = Math.round((x + w / 2) * 100) / 100
    const focalY = Math.round((y + h / 2) * 100) / 100
    return `${focalX}% ${focalY}%`
}

/**
 * Computes CSS background styles for displaying the cropped region of an image.
 *
 * Behavior:
 *  - When `forceCrop=true` (square thumbnails): always returns zoom-into-crop
 *    styles (the cropped square fills the container). The fit flag is ignored.
 *  - When `forceCrop=false` (non-square containers like cards/banners):
 *    - cropData.fit=true → returns zoom-into-crop styles. The consumer is
 *      responsible for wrapping the element in a centered square container
 *      (e.g. via `container-type: size` + `100cqmin`) so the cropped square
 *      is letterboxed inside the non-square frame.
 *    - cropData.fit=false → returns cover styles with the crop region's center
 *      as the focal point (full image visible, focal hint applied).
 *
 * Returns a CSS style object suitable for use with :style binding on a div
 * that has overflow: hidden and fixed dimensions.
 */
export function cropPreviewStyle(
    src: string,
    cropData: CropData | null | undefined,
    forceCrop = false,
): Record<string, string> {
    if (!cropData || !src) {
        return {
            backgroundImage: cssUrl(src),
            backgroundSize: 'cover',
            backgroundPosition: 'center',
        }
    }

    const x = cropData['x'] ?? 0
    const y = cropData['y'] ?? 0
    const w = cropData['width'] ?? 100
    const h = cropData['height'] ?? 100
    const showCrop = forceCrop || !!cropData['fit']

    if (!showCrop) {
        // Cover with focal point — full image, crop region centered
        const focalX = Math.round((x + w / 2) * 100) / 100
        const focalY = Math.round((y + h / 2) * 100) / 100
        return {
            backgroundImage: cssUrl(src),
            backgroundSize: 'cover',
            backgroundPosition: `${focalX}% ${focalY}%`,
        }
    }

    // Zoom into the crop region so the cropped square fills the container.
    //
    // CSS `background-position` percentage spec: P% positions the image
    // so its P% point aligns with the container's P% point. When the
    // image is scaled so the crop spans exactly the container, the
    // formula to make the visible region exactly the saved crop is:
    //     posX = x / (100 - w) * 100
    // (and same for y/h). At w=100 / h=100 there's no scrolling room so
    // posX / posY default to 0% (position is irrelevant when image fills
    // the container in that axis).
    //
    // backgroundSize handling:
    //   • w > 100 (crop wider than image, horizontal padding bars):
    //     image fills container HEIGHT exactly — `auto 100%`.
    //   • h > 100 (crop taller than image, vertical padding bars):
    //     image fills container WIDTH exactly — `100% auto`.
    //   • w ≤ 100 AND h ≤ 100 (crop inside image, zoom): standard
    //     `${100/w * 100}%` width-anchored zoom.
    //
    // No clamp on position values — overflow crops produce legitimate
    // negative or >100 backgroundPosition values that render as padding
    // bars filled by the consumer's container background-color.
    const round = (v: number) => Math.round(v * 100) / 100
    const position = (coord: number, dim: number): number => {
        const denom = 100 - dim
        return denom === 0 ? 0 : round(coord / denom * 100)
    }
    const posX = position(x, w)
    const posY = position(y, h)

    let backgroundSize: string
    if (w > 100) {
        backgroundSize = 'auto 100%'
    } else if (h > 100) {
        backgroundSize = '100% auto'
    } else {
        const bgSize = w > 0 ? Math.round(100 / w * 10000) / 100 : 100
        backgroundSize = `${bgSize}%`
    }

    return {
        backgroundImage: cssUrl(src),
        backgroundSize,
        backgroundPosition: `${posX}% ${posY}%`,
        backgroundRepeat: 'no-repeat',
    }
}

/**
 * Returns true when the cropData indicates fit-to-frame mode AND the consumer
 * is rendering a non-square container (forceCrop=false). Consumers can use
 * this to know whether to wrap the image element in a square inner container.
 */
export function shouldFitFrame(
    cropData: CropData | null | undefined,
    forceCrop = false,
): boolean {
    return !forceCrop && !!cropData?.['fit']
}

/**
 * Per-edge magnetic snap: any crop edge within `threshold`% of the image edge snaps flush to it,
 * independently. A small accidental overshoot (x = -1) snaps to 0; a deliberate large overshoot
 * (a square crop of a wide image, y = -150) is left untouched. Snapping resizes toward the bound,
 * holding the opposite edge fixed.
 */
export function snapCropEdges<T extends {x: number, y: number, width: number, height: number}>(crop: T, threshold = 1.5): T {
    let {x, y, width, height} = crop
    if (Math.abs(x) <= threshold) { width += x; x = 0 }               // left  -> 0
    if (Math.abs(x + width - 100) <= threshold) { width = 100 - x }   // right -> 100
    if (Math.abs(y) <= threshold) { height += y; y = 0 }              // top   -> 0
    if (Math.abs(y + height - 100) <= threshold) { height = 100 - y } // bottom-> 100
    return {...crop, x, y, width, height}
}

/** Where the picture lies on the cropper's canvas, in pixels. */
export type ImageBounds = {x: number, y: number, w: number, h: number}

/** A crop selection on the cropper's canvas, in pixels. */
export type CropSelection = {x: number, y: number, width: number, height: number}

/** The largest square on the picture, in its middle. */
export function centredSquare(bounds: ImageBounds): CropSelection {
    const size = Math.min(bounds.w, bounds.h)
    return {x: bounds.x + (bounds.w - size) / 2, y: bounds.y + (bounds.h - size) / 2, width: size, height: size}
}

/**
 * The square the cropper opens with: the stored crop made square around its centre, or the largest centred square when there
 * is no stored crop or it is too small to be one.
 */
export function initialCropSelection(crop: CropData | null | undefined, bounds: ImageBounds): CropSelection {
    const cropW = crop?.width ?? 0
    const cropH = crop?.height ?? 0
    if (!crop || cropW <= 10 || cropH <= 10) return centredSquare(bounds)
    // crop data is stored as percentages of the image, so it is laid on the image bounds (not the canvas)
    const x = bounds.x + ((crop.x ?? 0) / 100) * bounds.w
    const y = bounds.y + ((crop.y ?? 0) / 100) * bounds.h
    const width = (cropW / 100) * bounds.w
    const height = (cropH / 100) * bounds.h
    const size = Math.min(width, height)
    return {x: x + (width - size) / 2, y: y + (height - size) / 2, width: size, height: size}
}

/**
 * The selection held to what a crop may be, or null when it already is: a square of at least 10px, at most the longer side of
 * the picture (so it never overflows both axes), and inside the picture on every axis it fits on. On an axis it is longer than
 * the picture its position is left alone; the overflow is shown as padding bars by cropPreviewStyle.
 */
export function constrainCropSelection(selection: CropSelection, bounds: ImageBounds): CropSelection | null {
    let {x, y, width, height} = selection
    let changed = false
    const maxSize = Math.max(bounds.w, bounds.h)

    // floor at a sane minimum
    if (width < 10) { width = 10; changed = true }
    if (height < 10) { height = 10; changed = true }

    // cap at the longer side
    if (width > maxSize) { width = maxSize; changed = true }
    if (height > maxSize) { height = maxSize; changed = true }

    // square again after the size cap
    if (Math.abs(width - height) > 1) {
        const squareSize = Math.min(width, height)
        if (squareSize < width) x += (width - squareSize) / 2
        if (squareSize < height) y += (height - squareSize) / 2
        width = squareSize
        height = squareSize
        changed = true
    }

    const maxX = bounds.x + bounds.w
    const maxY = bounds.y + bounds.h
    if (width <= bounds.w) {
        if (x < bounds.x) { x = bounds.x; changed = true }
        if (x + width > maxX) { x = maxX - width; changed = true }
    }
    if (height <= bounds.h) {
        if (y < bounds.y) { y = bounds.y; changed = true }
        if (y + height > maxY) { y = maxY - height; changed = true }
    }

    return changed ? {x, y, width, height} : null
}

/**
 * The selection as percentages of the picture. Nothing is clamped: a crop may exceed the picture on one axis (negative x or y, or
 * a side over 100), which renders as padding bars. Edges within a little of the picture's edges snap to them.
 */
export function cropFromSelection(selection: CropSelection, bounds: ImageBounds): CropSelection {
    const round = (v: number) => Math.round(v * 100) / 100
    return snapCropEdges({
        x: round(((selection.x - bounds.x) / bounds.w) * 100),
        y: round(((selection.y - bounds.y) / bounds.h) * 100),
        width: round((selection.width / bounds.w) * 100),
        height: round((selection.height / bounds.h) * 100),
    })
}
