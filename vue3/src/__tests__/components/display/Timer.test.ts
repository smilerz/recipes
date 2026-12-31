/** The recipe step's kitchen timer. */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest'
import {mount} from '@vue/test-utils'
import {nextTick} from 'vue'
import {createI18n} from 'vue-i18n'
import {Settings} from 'luxon'

import Timer from '@/components/display/Timer.vue'

function mountTimer(seconds = 600) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(Timer, {props: {seconds}, global: {plugins: [i18n]}})
}

type Wrapper = ReturnType<typeof mountTimer>

const shown = (w: Wrapper) => w.get('.v-alert-title').text()
const progress = (w: Wrapper) => Number(w.get('[role="progressbar"]').attributes('aria-valuenow'))

async function pass(ms: number) {
    vi.advanceTimersByTime(ms)
    await nextTick()
}

/** the clock moves on while the browser runs no timers, as for a hidden tab or a screen that is off */
function sleep(ms: number) {
    vi.setSystemTime(Date.now() + ms)
}

async function press(w: Wrapper, icon: string) {
    await w.findAll('button').find(b => b.find('.' + icon).exists())!.trigger('click')
}

// the finish time is written the way the locale writes it
Settings.defaultLocale = 'en-US'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('Timer countdown follows the clock', () => {
    it('counts one second for each second', async () => {
        const w = mountTimer()
        expect(shown(w)).toBe('00:10:00')
        await pass(1000)
        expect(shown(w)).toBe('00:09:59')
        await pass(2000)
        expect(shown(w)).toBe('00:09:57')
    })

    it('catches up with the time that passed while timers were held back', async () => {
        const w = mountTimer()
        sleep(60000)
        await pass(1000)
        expect(shown(w)).toBe('00:08:59')
    })

    it('is finished, and stays at zero, when the time ran out while asleep', async () => {
        const w = mountTimer()
        sleep(3600000)
        await pass(1000)
        expect(shown(w)).toBe('00:00:00')
        expect(progress(w)).toBe(100)
        await pass(5000)
        expect(shown(w)).toBe('00:00:00')
    })

    it('names the time it ran out, not the time the screen came back', async () => {
        vi.setSystemTime(new Date(2026, 0, 15, 10, 0, 0))
        const w = mountTimer()
        sleep(3600000)
        await pass(1000)
        expect(w.get('.v-alert__content').text()).toMatch(/FinishedAt 10:10\sAM/)
    })

    it('does not count while paused, and goes on from where it was', async () => {
        const w = mountTimer()
        await pass(1500)
        await press(w, 'fa-pause')
        sleep(60000)
        await pass(60000)
        expect(shown(w)).toBe('00:09:59')

        await press(w, 'fa-play')
        await pass(500)
        expect(shown(w)).toBe('00:09:58')
    })

    it('adds and removes a minute while running', async () => {
        const w = mountTimer()
        await pass(1000)
        await press(w, 'fa-plus')
        expect(shown(w)).toBe('00:10:59')
        await press(w, 'fa-minus')
        await press(w, 'fa-minus')
        expect(shown(w)).toBe('00:08:59')
        await pass(1000)
        expect(shown(w)).toBe('00:08:58')
    })

    it('adds and removes a minute while paused', async () => {
        const w = mountTimer()
        await press(w, 'fa-pause')
        await press(w, 'fa-plus')
        sleep(60000)
        await pass(1000)
        expect(shown(w)).toBe('00:11:00')
        await press(w, 'fa-play')
        await pass(1000)
        expect(shown(w)).toBe('00:10:59')
    })

    it('counts down again when a minute is added long after it finished', async () => {
        const w = mountTimer(30)
        sleep(600000)
        await pass(1000)
        await press(w, 'fa-plus')
        expect(shown(w)).toBe('00:01:00')
        await pass(1000)
        expect(shown(w)).toBe('00:00:59')
    })

    it('does not go below zero when more than is left is removed', async () => {
        const w = mountTimer(30)
        await press(w, 'fa-minus')
        expect(shown(w)).toBe('00:00:00')
        await pass(1000)
        expect(shown(w)).toBe('00:00:00')
    })

    it('goes back to its full time and says it stopped', async () => {
        const w = mountTimer()
        await pass(5000)
        await press(w, 'fa-stop')
        expect(shown(w)).toBe('00:10:00')
        expect(w.emitted('stop')).toHaveLength(1)
        await pass(1000)
        expect(shown(w)).toBe('00:09:59')
    })
})

describe('Timer unmount', () => {
    it('leaves no interval running', () => {
        const started = vi.spyOn(window, 'setInterval')
        const cleared = vi.spyOn(window, 'clearInterval')
        const w = mountTimer()
        w.unmount()
        expect(started).toHaveBeenCalledTimes(1)
        expect(cleared).toHaveBeenCalledWith(started.mock.results[0].value)
    })
})
