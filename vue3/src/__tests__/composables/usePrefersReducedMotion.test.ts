/**
 * usePrefersReducedMotion reports the user's "reduce motion" operating-system preference and follows it while the page is open.
 */
import {afterEach, describe, expect, it} from 'vitest'
import {defineComponent, h} from 'vue'
import {mount} from '@vue/test-utils'
import {usePrefersReducedMotion} from '@/composables/usePrefersReducedMotion'
import {mockReducedMotion} from '../reducedMotion'

let motion: ReturnType<typeof mockReducedMotion>

function mountReading() {
    let reduced!: ReturnType<typeof usePrefersReducedMotion>
    const wrapper = mount(defineComponent({
        setup() {
            reduced = usePrefersReducedMotion()
            return () => h('div')
        },
    }))
    return {wrapper, reduced}
}

afterEach(() => {
    motion?.restore()
})

describe('usePrefersReducedMotion', () => {
    it('is false when the user has no preference', () => {
        motion = mockReducedMotion(false)
        expect(mountReading().reduced.value).toBe(false)
    })

    it('is true when the user prefers reduced motion', () => {
        motion = mockReducedMotion(true)
        expect(mountReading().reduced.value).toBe(true)
    })

    it('follows a change of the preference while the page is open', () => {
        motion = mockReducedMotion(false)
        const {reduced} = mountReading()
        motion.set(true)
        expect(reduced.value).toBe(true)
        motion.set(false)
        expect(reduced.value).toBe(false)
    })

    it('stops listening when the component is unmounted', () => {
        motion = mockReducedMotion(false)
        const {wrapper} = mountReading()
        expect(motion.listenerCount()).toBe(1)
        wrapper.unmount()
        expect(motion.listenerCount()).toBe(0)
    })

    it('is false, without an error, where the browser cannot answer', () => {
        const real = window.matchMedia
        window.matchMedia = undefined as unknown as typeof window.matchMedia
        try {
            expect(usePrefersReducedMotion().value).toBe(false)
        } finally {
            window.matchMedia = real
        }
    })
})
