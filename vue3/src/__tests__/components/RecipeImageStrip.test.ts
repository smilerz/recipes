/** The thumbnail row under the hero: every image except the one the hero shows, which is the primary one or, with none marked, the first. */
import {describe, it, expect} from 'vitest'
import {mount} from '@vue/test-utils'
import RecipeImageStrip from '@/components/display/RecipeImageStrip.vue'

const image = (id: number, isPrimary = false) => ({id, isPrimary, file: `/media/${id}.jpg`, cropData: null}) as any

function mountStrip(images: any[], heroIndex: number) {
    return mount(RecipeImageStrip, {props: {images, heroIndex}, global: {stubs: {VAvatar: {template: '<div class="thumb"><slot/></div>'}, VImg: true}}})
}

describe('RecipeImageStrip', () => {
    it('shows no thumbnail for a recipe whose only image is not marked primary (the hero already shows it)', () => {
        expect(mountStrip([image(1)], 0).findAll('.thumb')).toHaveLength(0)
    })

    it('shows the images other than the hero', () => {
        expect(mountStrip([image(1), image(2, true), image(3)], 1).findAll('.thumb')).toHaveLength(2)
    })

    it('opens the lightbox at the thumbnail\'s place in the full list', async () => {
        const w = mountStrip([image(1), image(2, true), image(3)], 1)

        await w.findAll('.thumb')[1].trigger('click')

        expect(w.emitted('open-lightbox')![0]).toEqual([2])
    })
})

describe('RecipeImageStrip thumbnail source', () => {
    it('is the image\'s file address, and empty when the file is not an address', () => {
        const w = mount(RecipeImageStrip, {
            props: {images: [image(1, true), image(2), {...image(3), file: new Blob()}], heroIndex: 0},
            global: {stubs: {VAvatar: {template: '<div class="thumb"><slot/></div>'}, VImg: {props: ['src'], template: '<i class="img" :data-src="src"/>'}}},
        })

        expect(w.findAll('.img').map(i => i.attributes('data-src'))).toEqual(['/media/2.jpg', ''])
    })
})
