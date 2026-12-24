import { vi, afterEach } from 'vitest'
import { config, enableAutoUnmount } from '@vue/test-utils'
import { createVuetify } from 'vuetify'
import { vuetifyOptions } from '@/vuetify'
import { currentTestDisplay, setTestDisplay } from './src/__tests__/testDisplay'
import * as vuetifyComponents from 'vuetify/components'
import * as vuetifyDirectives from 'vuetify/directives'
import type { App } from 'vue'

// Register a Vuetify instance with the production options (theme, icon aliases,
// locale, defaults) for every test. Components and directives are registered too, so
// a test that compiles a template at runtime (a string `template:`) finds them;
// templates in .vue files are still auto-imported like the production build.
//
// Browser-API polyfills below cover jsdom gaps Vuetify relies on at runtime
// (matchMedia, ResizeObserver, IntersectionObserver). Without them Vuetify
// mounts but throws on first reactive layout call.
type VuetifyOptions = NonNullable<Parameters<typeof createVuetify>[0]>

const baseOptions: VuetifyOptions = {
    ...vuetifyOptions,
    // Registered globally so a test that compiles a template at runtime (a string `template:`) finds the components it uses
    // without installing a Vuetify of its own.
    components: vuetifyComponents,
    directives: vuetifyDirectives,
}

// A test that needs another display than the production one (always mobile, always desktop) says so with setTestDisplay; it applies
// to the mounts that follow in that test and is reset after it. Each mount gets exactly one Vuetify, and a fresh one, so state (theme,
// locale) cannot leak from one test into the next; a test never installs a second one over it.
const vuetifyPlugin = {
    install(app: App) {
        const override = currentTestDisplay()
        const display = override ? {...(baseOptions.display ?? {}), ...override} : baseOptions.display
        createVuetify({...baseOptions, display}).install(app)
    },
}

afterEach(() => {
    setTestDisplay(undefined)
})

// Capture Vue runtime errors per test. `expect(w.exists()).toBe(true)` is true
// even when a component logged a Vue runtime error during render — its job is
// to verify mount didn't throw, not that rendering succeeded. This plugin
// installs an app-level errorHandler that records exceptions, and afterEach
// fails the test if any were captured. Tests that legitimately exercise
// error paths can clear the buffer with vueErrors.length = 0.
export const vueErrors: Array<{ err: unknown; info: string }> = []
const errorTrackerPlugin = {
    install(app: App) {
        app.config.errorHandler = (err, _instance, info) => {
            vueErrors.push({ err, info })
        }
    },
}

config.global.plugins = [...(config.global.plugins ?? []), vuetifyPlugin, errorTrackerPlugin]

// Unmount every mounted wrapper after each test. Most tests never call wrapper.unmount(), so
// components with lingering timers survive to global teardown — notably VImg's load-poll setTimeout
// (VImg.js: onBeforeUnmount -> clearTimeout(timer)), which otherwise fires after jsdom is gone and
// crashes the run with "window is not defined" (~1/3 of runs, all tests actually passing).
enableAutoUnmount(afterEach)

afterEach(() => {
    if (vueErrors.length > 0) {
        const captured = [...vueErrors]
        vueErrors.length = 0
        const lines = captured.map((e, i) => {
            const message = e.err instanceof Error ? e.err.message : String(e.err)
            return `  [${i + 1}] (${e.info}) ${message}`
        })
        throw new Error(`Vue runtime error(s) during test:\n${lines.join('\n')}`)
    }
})


// Vuetify asks matchMedia for its breakpoints ("(min-width: 960px)") once jsdom has a matchMedia of its own (31.3 and later), so the
// stub answers the width queries from the window as a browser would; any other query does not match
function matchesQuery(query: string): boolean {
    const min = /\(min-width:\s*([\d.]+)px\)/.exec(query)
    const max = /\(max-width:\s*([\d.]+)px\)/.exec(query)
    if (!min && !max) return false
    return (!min || window.innerWidth >= Number(min[1])) && (!max || window.innerWidth <= Number(max[1]))
}

Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
        matches: matchesQuery(query),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
    })),
})

// Mock ResizeObserver (used by Vuetify). Must be a class, not an arrow
// factory — Vuetify's source TS calls `new ResizeObserver(...)` and
// vitest inlines vuetify source so `vi.fn().mockImplementation(() => ({}))`
// is rejected as "not a constructor".
class MockResizeObserver {
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = vi.fn()
    constructor(_callback: any) {}
}
global.ResizeObserver = MockResizeObserver as any

window.print = vi.fn()

// Mock window.scrollTo — jsdom doesn't implement it, so any code path that
// calls it (Vuetify VOverlay, page navigation handlers, etc.) prints
// "Not implemented: Window's scrollTo() method" to stderr. The mock keeps
// that output clean without changing behavior.
window.scrollTo = vi.fn() as any

class MockIntersectionObserver {
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = vi.fn()
    constructor(_callback: any, _options?: any) {}
}
global.IntersectionObserver = MockIntersectionObserver as any

// Mock window.visualViewport — jsdom doesn't implement it. Vuetify's
// number-scaler dialog reads visualViewport for keyboard-aware positioning.
;(window as any).visualViewport = {
    width: window.innerWidth,
    height: window.innerHeight,
    offsetLeft: 0,
    offsetTop: 0,
    pageLeft: 0,
    pageTop: 0,
    scale: 1,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
}
