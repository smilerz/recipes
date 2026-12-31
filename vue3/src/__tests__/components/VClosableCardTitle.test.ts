/**
 * VClosableCardTitle is the header of every dialog. It is unchanged unless a dialog opts in with scroll-aware, which pins it to the top of
 * the scrolling dialog and, on mobile, collapses it to one small button while the content scrolls down.
 */
import {afterEach, beforeEach, describe, expect, it} from 'vitest'
import {h} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import VClosableCardTitle from '@/components/dialogs/VClosableCardTitle.vue'
import {setTestDisplay} from '../testDisplay'
import {makeScroller, removeScroller, scrollerHost, scrollTo} from '../scrollContainer'

function mountTitle(props: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}) {
    return mount(VClosableCardTitle, {
        props: {title: 'Edit food', ...props},
        attrs,
        attachTo: scrollerHost(),
        global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})]},
    })
}

beforeEach(() => {
    makeScroller()
})

afterEach(removeScroller)

describe('VClosableCardTitle', () => {
    it('renders its title in a card title, with no bar around it', () => {
        const w = mountTitle()
        expect(w.get('.v-card-title').text()).toContain('Edit food')
        expect(w.find('.chrome-bar').exists()).toBe(false)
        expect(w.get('.v-card-title').text()).toBe('Edit food')
        expect(w.find('.v-card-title button[aria-label="Close"]').exists()).toBe(true)
    })

    it('passes classes given to it on to the card title', () => {
        const w = mountTitle({}, {class: 'my-class'})
        expect(w.get('.v-card-title').classes()).toContain('my-class')
    })

    it('closes the dialog it is bound to, and says so', async () => {
        const w = mountTitle({modelValue: true})
        await w.get('button').trigger('click')
        expect(w.emitted('update:modelValue')?.[0]).toEqual([false])
        expect(w.emitted('close')).toHaveLength(1)
    })

    it('has no close button when told to hide it', () => {
        const w = mountTitle({hideClose: true})
        expect(w.find('button').exists()).toBe(false)
    })

    describe('scroll-aware', () => {
        it('puts the title in a bar pinned to the top, still with its close button', () => {
            const w = mountTitle({scrollAware: true})
            expect(w.get('.chrome-bar--top .v-card-title').text()).toContain('Edit food')
            expect(w.find('.chrome-bar--top button').exists()).toBe(true)
        })

        // a title and a close button are not reason enough to hide anything, as Back is not on a page
        it('stays on mobile when the dialog has nothing else in its header or footer', async () => {
            setTestDisplay({mobileBreakpoint: 9999})
            const w = mountTitle({scrollAware: true})
            await scrollTo(200)
            expect(w.find('.chrome-bar').classes()).not.toContain('chrome-bar--collapsed')
        })

        it('collapses on mobile while the content scrolls down when it has a toolbar', async () => {
            setTestDisplay({mobileBreakpoint: 9999})
            const w = mount(VClosableCardTitle, {
                props: {title: 'Edit food', scrollAware: true},
                slots: {toolbar: () => h('div', 'tabs')},
                attachTo: scrollerHost(),
                global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})]},
            })
            await scrollTo(200)
            expect(w.find('.chrome-bar').classes()).toContain('chrome-bar--collapsed')
        })

        it('passes classes given to it on to the card title here too', () => {
            const w = mountTitle({scrollAware: true}, {class: 'my-class'})
            expect(w.get('.v-card-title').classes()).toContain('my-class')
        })
    })

    // tabs or a search box that belong to the header and go away with it
    it('shows a toolbar under the title, in the same bar, so both collapse together', () => {
        const w = mount(VClosableCardTitle, {
            props: {title: 'Edit food', scrollAware: true},
            slots: {toolbar: () => h('div', {class: 'my-tabs'}, 'tabs')},
            attachTo: scrollerHost(),
            global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More'}}, missingWarn: false, fallbackWarn: false})]},
        })

        expect(w.get('.chrome-bar--top .my-tabs').text()).toBe('tabs')
        expect(w.get('.chrome-bar--top .v-card-title').text()).toContain('Edit food')
    })

    it('has no toolbar without one', () => {
        expect(mountTitle({scrollAware: true}).find('.my-tabs').exists()).toBe(false)
        // the title is all the bar holds
        const title = mountTitle({scrollAware: true}).get('.chrome-bar--top .v-card-title').element
        expect(title.parentElement!.children).toHaveLength(1)
        expect(title.closest('.chrome-bar--top')!.textContent!.trim()).toBe('Edit food')
    })

    // dialogs name their icon either as font classes ('fa-solid fa-carrot') or as an alias of the app ('$pantry')
    it('draws an icon given as font classes', () => {
        const w = mountTitle({icon: 'fa-solid fa-carrot'})

        expect(w.find('.v-card-title i.fa-carrot').exists()).toBe(true)
    })

    it('draws an icon given as an alias of the app, not as a class that does not exist', () => {
        const w = mountTitle({icon: '$save'})

        expect(w.find('.v-card-title i[class*="$save"]').exists()).toBe(false)
        expect(w.find('.v-card-title .v-icon').exists()).toBe(true)
    })
})

