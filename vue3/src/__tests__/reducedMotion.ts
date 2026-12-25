/**
 * Stands in for the user's "reduce motion" preference in tests: `window.matchMedia` answers the prefers-reduced-motion query from a value the
 * test sets, and keeps the change listeners so the test can flip the preference while a component is mounted.
 */
import {vi} from 'vitest'

type Listener = (event: { matches: boolean }) => void

export function mockReducedMotion(initial: boolean) {
    const original = window.matchMedia
    const listeners = new Set<Listener>()
    let reduced = initial

    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        get matches() {
            return query.includes('prefers-reduced-motion') ? reduced : false
        },
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        // only the reduce-motion query is the composable's: Vuetify listens to others (its dark/light theme) once jsdom has a matchMedia
        addEventListener: (_type: string, listener: Listener) => { if (query.includes('prefers-reduced-motion')) listeners.add(listener) },
        removeEventListener: (_type: string, listener: Listener) => { if (query.includes('prefers-reduced-motion')) listeners.delete(listener) },
        dispatchEvent: vi.fn(),
    }))

    return {
        /** the user changes the preference while the page is open */
        set(value: boolean) {
            reduced = value
            listeners.forEach(listener => listener({matches: value}))
        },
        listenerCount: () => listeners.size,
        restore() {
            window.matchMedia = original
        },
    }
}
