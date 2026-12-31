/**
 * Regression coverage for ImageLightbox.
 *
 * Tests navigation (prev/next wraparound), currentSrc resolution from
 * images[] or legacy src, and Escape/Arrow key handling.
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createRouter, createMemoryHistory} from 'vue-router'

import ImageLightbox from '@/components/display/ImageLightbox.vue'

function mountLightbox(props: {modelValue?: boolean, images?: string[], startIndex?: number, src?: string}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
    return mount(ImageLightbox, {
        props,
        global: {plugins: [i18n, router]},
    })
}

describe('ImageLightbox', () => {
    beforeEach(() => {
        vi.useFakeTimers()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('renders without error with no props (default images=[])', async () => {
        const w = mountLightbox({modelValue: false})
        expect(w.props('images')).toEqual([])
        expect(document.body.querySelector('.image-lightbox')).toBeNull()

        await w.setProps({modelValue: true})
        await flushPromises()

        expect((w.vm as any).currentSrc).toBe('')
        expect(document.body.querySelector('.lightbox-close')).not.toBeNull()
        expect(document.body.querySelector('.lightbox-nav')).toBeNull()
        expect(document.body.querySelector('.lightbox-counter')).toBeNull()
    })

    it('currentSrc falls back to legacy src when images[] is empty', async () => {
        const w = mountLightbox({modelValue: true, src: '/legacy.jpg'})
        await flushPromises()
        const vm = w.vm as any
        expect(vm.currentSrc).toBe('/legacy.jpg')
    })

    it('next() wraps around to 0 after last image', async () => {
        const w = mountLightbox({modelValue: true, images: ['/a.jpg', '/b.jpg']})
        await flushPromises()
        const vm = w.vm as any
        expect(vm.currentSrc).toBe('/a.jpg')
        vm.next()
        await flushPromises()
        expect(vm.currentSrc).toBe('/b.jpg')
        vm.next()
        await flushPromises()
        expect(vm.currentSrc).toBe('/a.jpg')
    })

    it('prev() wraps around to last index from 0', async () => {
        const w = mountLightbox({modelValue: true, images: ['/a.jpg', '/b.jpg', '/c.jpg']})
        await flushPromises()
        const vm = w.vm as any
        expect(vm.currentSrc).toBe('/a.jpg')
        vm.prev()
        await flushPromises()
        expect(vm.currentSrc).toBe('/c.jpg')
    })

    it('resets currentIndex to startIndex when show flips true', async () => {
        const w = mountLightbox({modelValue: false, images: ['/a.jpg', '/b.jpg', '/c.jpg'], startIndex: 2})
        await w.setProps({modelValue: true})
        await flushPromises()
        const vm = w.vm as any
        expect(vm.currentSrc).toBe('/c.jpg')
    })

    it('moves to a new startIndex given while it is open', async () => {
        const w = mountLightbox({modelValue: true, images: ['/a.jpg', '/b.jpg', '/c.jpg']})
        await flushPromises()

        await w.setProps({startIndex: 1})

        expect((w.vm as any).currentSrc).toBe('/b.jpg')
    })
})

describe('ImageLightbox keys, swipes and closing', () => {
    let mounted: ReturnType<typeof mountLightbox>[] = []

    beforeEach(() => {
        document.body.innerHTML = ''
    })

    afterEach(() => {
        mounted.forEach(w => w.unmount())
        mounted = []
        vi.restoreAllMocks()
    })

    async function open(images = ['/a.jpg', '/b.jpg', '/c.jpg']) {
        const w = mountLightbox({modelValue: true, images})
        mounted.push(w)
        await flushPromises()
        return w
    }
    const counter = () => document.body.querySelector('.lightbox-counter')!.textContent!.trim()
    const surface = () => document.body.querySelector('.image-lightbox .bg-black') as HTMLElement
    const key = async (name: string) => {
        document.dispatchEvent(new KeyboardEvent('keydown', {key: name}))
        await flushPromises()
    }
    const swipe = async (from: number, to: number) => {
        surface().dispatchEvent(Object.assign(new Event('touchstart', {bubbles: true}), {touches: [{clientX: from}]}))
        const end = Object.assign(new Event('touchend', {bubbles: true, cancelable: true}), {changedTouches: [{clientX: to}]})
        surface().dispatchEvent(end)
        await flushPromises()
        return end
    }

    it('moves with the arrow keys, wrapping at both ends, and ignores other keys', async () => {
        await open()
        expect(counter()).toBe('1 / 3')
        await key('ArrowLeft')
        expect(counter()).toBe('3 / 3')
        await key('ArrowRight')
        expect(counter()).toBe('1 / 3')
        await key('ArrowRight')
        expect(counter()).toBe('2 / 3')
        await key('a')
        expect(counter()).toBe('2 / 3')
    })

    it('closes on Escape', async () => {
        const w = await open()
        await key('Escape')
        expect(w.emitted('update:modelValue')).toEqual([[false]])
    })

    it('goes on with a swipe to the left and back with a swipe to the right', async () => {
        await open()
        const left = await swipe(200, 100)
        expect(counter()).toBe('2 / 3')
        expect(left.defaultPrevented).toBe(true)
        await swipe(100, 200)
        expect(counter()).toBe('1 / 3')
    })

    it('takes a movement of 50 pixels or less for a tap, not a swipe', async () => {
        await open()
        const short = await swipe(200, 150)
        expect(counter()).toBe('1 / 3')
        expect(short.defaultPrevented).toBe(false)
        await swipe(200, 149)
        expect(counter()).toBe('2 / 3')
    })

    it('closes on a click of the backdrop but not of the picture', async () => {
        const w = await open()
        ;(document.body.querySelector('.image-lightbox .v-img') as HTMLElement).click()
        expect(w.emitted('update:modelValue')).toBeUndefined()

        surface().click()
        expect(w.emitted('update:modelValue')).toEqual([[false]])
    })

    it('stops listening for keys when it is removed', async () => {
        const added = vi.spyOn(document, 'addEventListener')
        const removed = vi.spyOn(document, 'removeEventListener')
        const w = mountLightbox({modelValue: true, images: ['/a.jpg']})
        // the component's own handler, by name: the dialog listens for keys too
        const listener = added.mock.calls.find(c => c[0] === 'keydown' && (c[1] as {name?: string}).name === 'onKeyDown')![1]

        w.unmount()

        expect(removed.mock.calls.filter(c => c[0] === 'keydown' && c[1] === listener)).toHaveLength(1)
    })
})
