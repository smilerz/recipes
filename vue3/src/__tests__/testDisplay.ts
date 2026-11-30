/**
 * The display a test wants for the mounts that follow (always mobile, always desktop). The shared test setup
 * (vitest.setup.dom.ts) reads it when it gives each mounted app its one Vuetify instance, and resets it after every test.
 */
import type {createVuetify} from 'vuetify'

type VuetifyOptions = NonNullable<Parameters<typeof createVuetify>[0]>
export type TestDisplay = VuetifyOptions['display']

let current: TestDisplay | undefined

/** Another display than the production one for the next mounts of this test, e.g. `{mobileBreakpoint: 9999}` for always mobile */
export function setTestDisplay(display: TestDisplay | undefined) {
    current = display
}

export function currentTestDisplay(): TestDisplay | undefined {
    return current
}
