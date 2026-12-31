/**
 * Regression coverage for CropImage.
 *
 * Tests the fit-frame branch (letterboxing cropped square inside container)
 * and the crop-preview style computation.
 */
import {describe, it, expect, vi} from 'vitest'
import {mount} from '@vue/test-utils'

import CropImage from '@/components/display/CropImage.vue'
import type {CropData} from '@/openapi'

function mountCrop(props: {src?: string | null, cropData?: CropData | null, forceCrop?: boolean, width?: string, height?: string, rounded?: boolean | string}) {
    return mount(CropImage, {
        props,
        global: {plugins: []},
    })
}

describe('CropImage', () => {
    it('applies crop-image class to the root', () => {
        const w = mountCrop({src: '/x.jpg'})
        expect(w.find('.crop-image').exists()).toBe(true)
    })

    it('adds crop-image-fit-frame when cropData has fit=true and forceCrop=false', () => {
        const w = mountCrop({
            src: '/x.jpg',
            cropData: {x: 0, y: 0, width: 50, height: 50, fit: true},
            forceCrop: false,
        })
        expect(w.find('.crop-image-fit-frame').exists()).toBe(true)
    })

    it('does NOT add fit-frame when forceCrop=true (square thumbnails always zoom-in)', () => {
        const w = mountCrop({
            src: '/x.jpg',
            cropData: {x: 0, y: 0, width: 50, height: 50, fit: true},
            forceCrop: true,
        })
        expect(w.find('.crop-image-fit-frame').exists()).toBe(false)
    })

    it('does NOT add fit-frame without cropData', () => {
        const w = mountCrop({src: '/x.jpg'})
        expect(w.find('.crop-image-fit-frame').exists()).toBe(false)
    })

    it('renders a fit-inner element only when in fit-frame mode', () => {
        const withFit = mountCrop({
            src: '/x.jpg',
            cropData: {x: 0, y: 0, width: 50, height: 50, fit: true},
        })
        const withoutFit = mountCrop({src: '/x.jpg'})
        expect(withFit.find('.crop-image-fit-inner').exists()).toBe(true)
        expect(withoutFit.find('.crop-image-fit-inner').exists()).toBe(false)
    })
})

// the picture is a CSS background, so what is shown is all in the styles
describe('CropImage styles', () => {
    const styleOf = (el: Element) => (el as HTMLElement).style
    const cropped = {x: 20, y: 10, width: 50, height: 50}

    it('draws the whole picture, covering and centred, on the root when there is no crop', () => {
        const root = styleOf(mountCrop({src: '/x.jpg'}).get('.crop-image').element)

        expect(root.backgroundImage).toContain('/x.jpg')
        expect(root.backgroundSize).toBe('cover')
        // jsdom writes the one keyword out for both axes
        expect(root.backgroundPosition).toBe('center center')
        expect(root.borderRadius).toBe('')
    })

    it('takes the width, height and rounding it is given', () => {
        const root = styleOf(mountCrop({src: '/x.jpg', width: '120px', height: '80px', rounded: true}).get('.crop-image').element)

        expect([root.width, root.height, root.borderRadius]).toEqual(['120px', '80px', '4px'])
        expect(styleOf(mountCrop({src: '/x.jpg', rounded: '12px'}).element).borderRadius).toBe('12px')
    })

    it('centres on the middle of the crop when not zooming in', () => {
        const root = styleOf(mountCrop({src: '/x.jpg', cropData: cropped}).element)

        expect(root.backgroundPosition).toBe('45% 35%')
        expect(root.backgroundSize).toBe('cover')
    })

    it('puts the picture on the inner square of a fit frame, not on the frame, and rounds the square', () => {
        const w = mountCrop({src: '/x.jpg', cropData: {...cropped, fit: true}, rounded: '12px', width: '120px'})
        const root = styleOf(w.element)
        const inner = styleOf(w.get('.crop-image-fit-inner').element)

        expect(root.backgroundImage).toBe('')
        expect(root.width).toBe('120px')
        expect(inner.backgroundImage).toContain('/x.jpg')
        expect(inner.borderRadius).toBe('12px')
        expect(inner.width).toBe('')
    })
})
