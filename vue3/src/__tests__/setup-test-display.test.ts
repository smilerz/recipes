/**
 * Every mounted test app gets exactly one Vuetify instance, with the production options (vitest.setup.dom.ts). A test that
 * needs another display (always mobile, always desktop) says so with setTestDisplay, which applies to the mounts that follow
 * and is reset after the test: it never installs a second Vuetify over the first.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {defineComponent, h} from 'vue'
import {useDisplay} from 'vuetify'
import {setTestDisplay} from '@/__tests__/testDisplay'

const Probe = defineComponent({setup() {
    const display = useDisplay()
    return () => h('div', `${display.mobile.value}:${display.mobileBreakpoint.value}`)
}})

describe('setTestDisplay', () => {
    afterEach(() => vi.restoreAllMocks())

    it('starts every test with the production breakpoint', () => {
        expect(mount(Probe).text()).toMatch(/:md$/)
    })

    it('makes the next mounts always mobile', () => {
        setTestDisplay({mobileBreakpoint: 9999})

        expect(mount(Probe).text()).toBe('true:9999')
    })

    it('makes the next mounts always desktop', () => {
        setTestDisplay({mobileBreakpoint: 0})

        expect(mount(Probe).text()).toBe('false:0')
    })

    it('can be changed between mounts of one test', () => {
        setTestDisplay({mobileBreakpoint: 9999})
        const mobile = mount(Probe).text()
        setTestDisplay({mobileBreakpoint: 0})

        expect([mobile, mount(Probe).text()]).toEqual(['true:9999', 'false:0'])
    })

    it('is reset for the next test', () => {
        expect(mount(Probe).text()).toMatch(/:md$/)
    })

    it('never installs a second Vuetify, so nothing warns about an override', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        setTestDisplay({mobileBreakpoint: 9999})

        mount(Probe)

        expect(warn.mock.calls.filter(call => String(call[0]).includes('already'))).toEqual([])
    })
})
