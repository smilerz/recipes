import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'

// Mock @vueuse/router before importing the composable
vi.mock('@vueuse/router', () => ({
    useRouteQuery: vi.fn(() => ({ value: '' })),
}))

import { useRouteQuery } from '@vueuse/router'
import { useDebouncedSearch } from '@/composables/useDebouncedSearch'

// the composable registers onUnmounted, so it runs inside a mounted component, as it does in the app; the hosts are unmounted after each test
const hosts: ReturnType<typeof mount>[] = []
function inComponent<T>(fn: () => T): T {
    let result!: T
    hosts.push(mount(defineComponent({setup() { result = fn(); return () => null }})))
    return result
}
afterEach(() => {
    hosts.splice(0).forEach(host => host.unmount())
})

describe('useDebouncedSearch', () => {
    beforeEach(() => {
        vi.useFakeTimers()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    describe('initialization', () => {
        it('starts with empty values by default', () => {
            const { inputValue, debouncedValue } = inComponent(() => useDebouncedSearch())
            expect(inputValue.value).toBe('')
            expect(debouncedValue.value).toBe('')
        })

        it('accepts initial value', () => {
            const { inputValue, debouncedValue } = inComponent(() => useDebouncedSearch({ initialValue: 'hello' }))
            expect(inputValue.value).toBe('hello')
            expect(debouncedValue.value).toBe('hello')
        })

        it('provides an AbortSignal', () => {
            const { signal } = inComponent(() => useDebouncedSearch())
            expect(signal.value).toBeInstanceOf(AbortSignal)
            expect(signal.value.aborted).toBe(false)
        })

        it('aborts the signal of the last search when the debounced search starts', async () => {
            const { inputValue, signal } = inComponent(() => useDebouncedSearch({ debounce: 300 }))
            const first = signal.value

            inputValue.value = 'test'
            await nextTick()
            expect(first.aborted).toBe(false)
            vi.advanceTimersByTime(300)

            expect(first.aborted).toBe(true)
            expect(signal.value.aborted).toBe(false)
        })
    })

    describe('debouncing', () => {
        it('does not update debouncedValue immediately', async () => {
            const { inputValue, debouncedValue } = inComponent(() => useDebouncedSearch({ debounce: 300 }))

            inputValue.value = 'test'
            await nextTick()

            expect(debouncedValue.value).toBe('')
        })

        it('updates debouncedValue after debounce delay', async () => {
            const { inputValue, debouncedValue } = inComponent(() => useDebouncedSearch({ debounce: 300 }))

            inputValue.value = 'test'
            await nextTick()

            vi.advanceTimersByTime(300)
            await nextTick()

            expect(debouncedValue.value).toBe('test')
        })

        // typed and taken back before the delay ran out: the old timer must not search for what is no longer in the box
        it('drops the pending search when the input goes back to what was last searched', async () => {
            const { inputValue, debouncedValue } = inComponent(() => useDebouncedSearch({ debounce: 300 }))

            inputValue.value = 'z'
            await nextTick()
            inputValue.value = ''
            await nextTick()
            vi.advanceTimersByTime(300)

            expect(debouncedValue.value).toBe('')
        })

        it('resets timer on rapid input changes', async () => {
            const { inputValue, debouncedValue } = inComponent(() => useDebouncedSearch({ debounce: 300 }))

            inputValue.value = 'a'
            await nextTick()
            vi.advanceTimersByTime(200)

            inputValue.value = 'ab'
            await nextTick()
            vi.advanceTimersByTime(200)

            // 400ms total but only 200ms since last change
            expect(debouncedValue.value).toBe('')

            vi.advanceTimersByTime(100)
            await nextTick()

            expect(debouncedValue.value).toBe('ab')
        })
    })

    describe('abort', () => {
        it('aborts the current signal', () => {
            const { signal, abort } = inComponent(() => useDebouncedSearch())

            const originalSignal = signal.value
            abort()

            expect(originalSignal.aborted).toBe(true)
        })

        it('provides a new signal after abort', () => {
            const { signal, abort } = inComponent(() => useDebouncedSearch())

            const originalSignal = signal.value
            abort()

            expect(signal.value).not.toBe(originalSignal)
            expect(signal.value.aborted).toBe(false)
        })
    })

    describe('flush', () => {
        it('immediately applies the current input value', async () => {
            const { inputValue, debouncedValue, flush } = inComponent(() => useDebouncedSearch({ debounce: 300 }))

            inputValue.value = 'flushed'
            await nextTick()

            flush()

            expect(debouncedValue.value).toBe('flushed')
        })

        it('aborts previous signal on flush', async () => {
            const { inputValue, signal, flush } = inComponent(() => useDebouncedSearch({ debounce: 300 }))

            const originalSignal = signal.value
            inputValue.value = 'test'
            await nextTick()
            flush()

            expect(originalSignal.aborted).toBe(true)
        })
    })

    describe('reset', () => {
        it('clears input and debounced values', async () => {
            const { inputValue, debouncedValue, reset } = inComponent(() => useDebouncedSearch({ initialValue: 'hello' }))

            reset()

            expect(inputValue.value).toBe('')
            expect(debouncedValue.value).toBe('')
        })

        it('aborts signal on reset', () => {
            const { signal, reset } = inComponent(() => useDebouncedSearch())

            const originalSignal = signal.value
            reset()

            expect(originalSignal.aborted).toBe(true)
        })
    })

    describe('unmount', () => {
        it('aborts the running search and drops the pending one', async () => {
            const { inputValue, debouncedValue, signal } = inComponent(() => useDebouncedSearch({ debounce: 300 }))
            const running = signal.value
            inputValue.value = 'late'
            await nextTick()

            hosts.pop()!.unmount()

            expect(running.aborted).toBe(true)
            vi.advanceTimersByTime(300)
            expect(debouncedValue.value).toBe('')
        })
    })
})

describe('useDebouncedSearch with a route query key', () => {
    let route: ReturnType<typeof ref<string>>
    beforeEach(() => {
        vi.useFakeTimers()
        route = ref('soup')
        vi.mocked(useRouteQuery).mockClear()
        vi.mocked(useRouteQuery).mockReturnValueOnce(route as any)
    })
    afterEach(() => {
        vi.useRealTimers()
    })

    const search = () => inComponent(() => useDebouncedSearch({routeQueryKey: 'query', debounce: 300, initialValue: 'unused'}))

    it('starts from what the address says under that key', () => {
        const {inputValue, debouncedValue} = search()

        expect(useRouteQuery).toHaveBeenCalledWith('query', '')
        expect([inputValue.value, debouncedValue.value]).toEqual(['soup', 'soup'])
    })

    it('writes what was typed to the address after the delay, not before', async () => {
        const {inputValue} = search()

        inputValue.value = 'bread'
        await nextTick()
        vi.advanceTimersByTime(299)
        expect(route.value).toBe('soup')
        vi.advanceTimersByTime(1)

        expect(route.value).toBe('bread')
    })

    it('takes over an address changed by back or forward at once, dropping what was still to be searched', async () => {
        const {inputValue, debouncedValue, signal} = search()
        const running = signal.value
        inputValue.value = 'half typed'
        await nextTick()

        route.value = 'stew'
        await nextTick()

        expect([inputValue.value, debouncedValue.value]).toEqual(['stew', 'stew'])
        expect(running.aborted).toBe(true)
        vi.advanceTimersByTime(300)
        expect([debouncedValue.value, route.value]).toEqual(['stew', 'stew'])
    })

    it('empties the search when the key leaves the address', async () => {
        const {inputValue, debouncedValue} = search()

        route.value = undefined
        await nextTick()

        expect([inputValue.value, debouncedValue.value]).toEqual(['', ''])
    })

    it('clears the address on reset', () => {
        const {reset} = search()

        reset()

        expect(route.value).toBe('')
    })
})
