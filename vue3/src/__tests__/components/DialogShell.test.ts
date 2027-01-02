/**
 * DialogShell is the one container for a standard dialog: it owns the v-dialog and its card, a header (title, icon, close), the body and an
 * optional footer. The header and footer are pinned to the card, which is the scroller they follow, and step aside on mobile while the
 * content scrolls. The dialog's content is only the body and the buttons.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {h} from 'vue'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import DialogShell from '@/components/dialogs/DialogShell.vue'
import shellSource from '@/components/dialogs/DialogShell.vue?raw'
import {setTestDisplay} from '../testDisplay'
import {adoptScroller, removeScroller, scrollTo} from '../scrollContainer'

// the real VDialog teleports its content to an overlay; this one renders it in place and shows what it was given
const VDialogStub = {inheritAttrs: false, template: '<div class="dialog-stub" v-bind="$attrs"><slot /></div>'}

function mountShell(props: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}, slots: Record<string, unknown> = {}) {
    return mount(DialogShell, {
        props: {modelValue: true, title: 'Batch edit', ...props},
        attrs,
        slots: {default: () => h('p', {class: 'body-content'}, 'the body'), ...slots},
        attachTo: document.body,
        global: {
            plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {More: 'More', Cancel: 'Cancel', Close: 'Close'}}, missingWarn: false, fallbackWarn: false})],
            stubs: {VDialog: VDialogStub, VBottomSheet: {inheritAttrs: false, template: '<div class="sheet-stub" v-bind="$attrs"><slot /></div>'}},
        },
    })
}

const actions = {actions: () => [h('button', {class: 'save'}, 'Save')]}

beforeEach(() => {
    setTestDisplay({mobileBreakpoint: 9999})
})

afterEach(removeScroller)

describe('DialogShell', () => {
    it('shows the title and a close button in a header bar pinned to the top', () => {
        const w = mountShell({icon: 'fa-solid fa-carrot', subTitle: 'Editing 3 Foods'})
        const header = w.get('.chrome-bar--top')
        expect(header.text()).toContain('Batch edit')
        expect(header.text()).toContain('Editing 3 Foods')
        expect(header.find('button').exists()).toBe(true)
    })

    // header and footer go together; a header with only its title and close button goes nowhere by itself
    it.each([['with a footer', actions, undefined, true], ['with only a title', {}, undefined, false], ['switched off', actions, false, false], ['switched on', {}, true, true]])(
        'on a phone %s: its bars step aside: %#', async (_name, slots, peek, away) => {
            const w = mountShell({peek}, {}, slots as Record<string, unknown>)
            adoptScroller(w.get('.v-card').element as HTMLElement)
            await flushPromises()
            await scrollTo(200)
            expect(w.get('.chrome-bar--top').classes().includes('chrome-bar--collapsed')).toBe(away)
        })

    it('puts what it is given as content in the body of the card', () => {
        const w = mountShell()
        expect(w.get('.v-card-text .body-content').text()).toBe('the body')
    })

    it('puts the actions in a footer bar pinned to the bottom, and has no footer without any', () => {
        const withActions = mountShell({}, {}, actions)
        expect(withActions.get('.chrome-bar--bottom').text()).toContain('Cancel')
        expect(withActions.get('.chrome-bar--bottom').text()).toContain('Save')
        expect(mountShell().find('.chrome-bar--bottom').exists()).toBe(false)
    })

    it('lets a dialog replace the title content', () => {
        const w = mountShell({}, {}, {title: () => h('span', {class: 'custom-title'}, 'Custom')})
        expect(w.get('.chrome-bar--top .custom-title').text()).toBe('Custom')
    })

    it('closes the dialog from the close button, and says so', async () => {
        const w = mountShell()
        await w.get('.chrome-bar--top .v-card-title button').trigger('click')
        expect(w.emitted('update:modelValue')?.[0]).toEqual([false])
    })

    it('has no close button when told to hide it', () => {
        // on mobile the bar also holds the small button that opens it again, so the close button is looked for in the title itself
        const w = mountShell({hideClose: true})
        expect(w.find('.chrome-bar--top .v-card-title button').exists()).toBe(false)
    })

    it('hands the options it does not know to the dialog, so each dialog keeps its own size, activator and persistence', () => {
        const w = mountShell({}, {'max-width': '1200px', activator: 'parent', persistent: true})
        const dialog = w.get('.dialog-stub')
        expect(dialog.attributes('max-width')).toBe('1200px')
        expect(dialog.attributes('activator')).toBe('parent')
        expect(dialog.attributes('persistent')).toBeDefined()
    })

    it('warns in development that a scrollable dialog scrolls its body, so the bars of the shell would do nothing', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        mountShell({}, {scrollable: true})
        expect(warn).toHaveBeenCalledTimes(1)
        expect(warn.mock.calls[0][0]).toContain('scrollable')
        warn.mockRestore()
    })

    it('does not warn for a dialog that is not scrollable', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        mountShell()
        expect(warn).not.toHaveBeenCalled()
        warn.mockRestore()
    })

    it('shows a progress bar while told it is loading', () => {
        const bar = (loading: boolean) => mountShell({loading}).get('.v-card [role="progressbar"]')
        expect(bar(true).attributes('aria-hidden')).toBe('false')
        expect(bar(false).attributes('aria-hidden')).toBe('true')
    })

    it('collapses the header and the footer on mobile while the card scrolls down: the card is the scroller they follow', async () => {
        const w = mountShell({}, {}, actions)
        adoptScroller(w.get('.v-card').element as HTMLElement)
        await scrollTo(200)
        expect(w.get('.chrome-bar--top').classes()).toContain('chrome-bar--collapsed')
        expect(w.get('.chrome-bar--bottom').classes()).toContain('chrome-bar--collapsed')
    })

    it('keeps both bars pinned on desktop, however the card scrolls', async () => {
        setTestDisplay({mobileBreakpoint: 0})
        const w = mountShell({}, {}, actions)
        adoptScroller(w.get('.v-card').element as HTMLElement)
        await scrollTo(200)
        expect(w.get('.chrome-bar--top').classes()).not.toContain('chrome-bar--collapsed')
        expect(w.get('.chrome-bar--bottom').classes()).not.toContain('chrome-bar--collapsed')
    })

    it('pads the body, unless the content is full-bleed (flush)', () => {
        expect(mountShell().get('.v-card-text').classes()).not.toContain('pa-0')
        expect(mountShell({flush: true}).get('.v-card-text').classes()).toContain('pa-0')
    })

    it('puts a toolbar (tabs, a search box) in the header bar under the title, and has none without one', () => {
        const w = mountShell({}, {}, {toolbar: () => h('div', {class: 'my-toolbar'}, 'tabs')})

        expect(w.get('.chrome-bar--top .my-toolbar').text()).toBe('tabs')
        expect(mountShell().find('.my-toolbar').exists()).toBe(false)
    })

    it('collapses the toolbar with the header on mobile while the card scrolls down', async () => {
        const w = mountShell({}, {}, {toolbar: () => h('div', {class: 'my-toolbar'}, 'tabs')})
        adoptScroller(w.get('.v-card').element as HTMLElement)
        await scrollTo(200)

        expect(w.get('.chrome-bar--top').classes()).toContain('chrome-bar--collapsed')
        expect(w.get('.chrome-bar--top').find('.my-toolbar').exists()).toBe(true)
    })

    // a sheet can be swiped away by the handle at its top; a short drag springs back
    it.each([[150, [[false]]], [50, undefined]])('closes a sheet dragged down by its handle %ipx', async (distance, closed) => {
        const w = mountShell({sheet: true})
        const handle = w.get('[data-test="sheet-handle"]')
        await handle.trigger('touchstart', {touches: [{clientY: 100}]})
        await handle.trigger('touchmove', {touches: [{clientY: 100 + distance}]})
        await handle.trigger('touchend')
        expect(w.emitted('update:modelValue')).toEqual(closed)
    })

    it('has no drag handle on a dialog', () => {
        expect(mountShell().find('[data-test="sheet-handle"]').exists()).toBe(false)
    })

    // a bottom sheet is a dialog that slides up from the bottom: the same header, body and footer, the same scroll behaviour
    it('can be a bottom sheet, with the same header, body and footer', () => {
        const w = mountShell({sheet: true}, {}, actions)

        expect(w.find('.dialog-stub').exists()).toBe(false)
        expect(w.get('.sheet-stub .chrome-bar--top').text()).toContain('Batch edit')
        expect(w.get('.sheet-stub .v-card-text .body-content').text()).toBe('the body')
        expect(w.find('.sheet-stub .chrome-bar--bottom .save').exists()).toBe(true)
    })

    it('is a dialog unless it is told it is a sheet', () => {
        const w = mountShell()

        expect(w.find('.sheet-stub').exists()).toBe(false)
        expect(w.find('.dialog-stub').exists()).toBe(true)
    })

    // where the card reaches the bottom edge of the screen, its last row must clear the strip a phone keeps there (an iPhone's home indicator)
    describe('at the bottom of a phone screen', () => {
        const inset = (w: ReturnType<typeof mountShell>) => (w.get('.v-card').element as HTMLElement).style.getPropertyValue('--dialog-bottom-inset')

        it('a bottom sheet gives its footer the strip', () => {
            expect(inset(mountShell({sheet: true}, {}, actions))).toContain('safe-area-inset-bottom')
        })

        it('a full-screen dialog gives its footer the strip', () => {
            expect(inset(mountShell({}, {fullscreen: true}, actions))).toContain('safe-area-inset-bottom')
            expect(inset(mountShell({}, {fullscreen: ''}, actions))).toContain('safe-area-inset-bottom')
        })

        it('a dialog in the middle of the screen does not', () => {
            expect(inset(mountShell({}, {}, actions))).toBe('')
            expect(inset(mountShell({}, {fullscreen: false}, actions))).toBe('')
        })

        it('a sheet or full-screen dialog with no footer pads the end of its card instead', () => {
            expect(mountShell({sheet: true}).get('.v-card').classes()).toContain('dialog-shell__card--no-footer')
            expect(mountShell({}, {fullscreen: true}).get('.v-card').classes()).toContain('dialog-shell__card--no-footer')
            expect(mountShell({sheet: true}, {}, actions).get('.v-card').classes()).not.toContain('dialog-shell__card--no-footer')
        })
    })

    // a sheet with a long body must not fill the screen, and the handle that drags it away must not scroll off with the content
    describe('a bottom sheet with a long body', () => {
        it('is capped well short of the visible height (dvh: vh on an iPhone counts what its toolbars cover)', () => {
            expect(mountShell({sheet: true}).get('.sheet-stub').attributes('max-height')).toBe('80dvh')
        })

        it('keeps the height its caller gives it', () => {
            expect(mountShell({sheet: true}, {'max-height': '75vh'}).get('.sheet-stub').attributes('max-height')).toBe('75vh')
        })

        it('leaves the height of a dialog alone', () => {
            expect(mountShell().get('.dialog-stub').attributes('max-height')).toBeUndefined()
        })

        // jsdom lays nothing out, so the rules that keep the handle and the header on screen are pinned in the source
        it('pins its handle to the top of the card, and its header under the handle', () => {
            const rule = (selector: string) => shellSource.split(`\n${selector} {`)[1]?.split('}')[0] ?? ''

            expect(mountShell({sheet: true}).get('.v-card').classes()).toContain('dialog-shell__card--sheet')
            expect(mountShell().get('.v-card').classes()).not.toContain('dialog-shell__card--sheet')
            expect(rule('.sheet-handle')).toContain('position: sticky')
            expect(rule('.sheet-handle')).toContain('top: 0')
            expect(rule('.sheet-handle')).toContain('flex: 0 0 24px')
            expect(rule('.dialog-shell__card--sheet :deep(> .chrome-bar--top)')).toContain('top: 24px')
        })
    })

    // the way out of a dialog is one neutral button the shell draws, so no dialog writes (and styles) its own
    describe('dismiss button', () => {
        const footerButtons = (w: ReturnType<typeof mountShell>) => w.get('.chrome-bar--bottom .v-card-actions').findAll('button').map(b => b.text())

        it('is a Cancel beside the actions, before them', () => {
            expect(footerButtons(mountShell({}, {}, actions))).toEqual(['Cancel', 'Save'])
        })

        it('is a Close where nothing is pending, with or without actions, and is then the footer on its own', () => {
            expect(footerButtons(mountShell({dismiss: 'close'}))).toEqual(['Close'])
            expect(footerButtons(mountShell({dismiss: 'close'}, {}, actions))).toEqual(['Close', 'Save'])
        })

        it('can be left out, for a dialog that has its own way out', () => {
            expect(footerButtons(mountShell({dismiss: 'none'}, {}, actions))).toEqual(['Save'])
            expect(mountShell({dismiss: 'none'}).find('.chrome-bar--bottom').exists()).toBe(false)
        })

        it('has no footer for a dialog without actions, as before', () => {
            expect(mountShell().find('.chrome-bar--bottom').exists()).toBe(false)
        })

        it('puts what the actions-start slot holds at the far left, before the dismiss button', () => {
            const w = mountShell({}, {}, {...actions, 'actions-start': () => h('button', {class: 'reset'}, 'Reset')})

            expect(footerButtons(w)).toEqual(['Reset', 'Cancel', 'Save'])
        })

        it('is neutral, not coloured like an action', () => {
            const classes = mountShell({}, {}, actions).get('.dialog-dismiss').classes()

            expect(classes).toContain('v-btn--variant-tonal')
            expect(classes.some(c => /^text-(save|create|edit|delete|cancel)$/.test(c))).toBe(false)
        })
    })

    // typed input is not lost by a stray click: every way out asks first, as an editor does
    describe('unsaved input (dirty)', () => {
        const closeCalls = (w: ReturnType<typeof mountShell>) => (w.emitted('update:modelValue') ?? []).filter(e => e[0] === false)
        const askedToDiscard = (w: ReturnType<typeof mountShell>) => w.findComponent({name: 'ActionConfirmDialog'}).exists()

        it('closes at once when nothing was typed, as before', async () => {
            const w = mountShell({dirty: false}, {}, actions)
            await w.get('.chrome-bar--bottom .dialog-dismiss').trigger('click')
            expect(closeCalls(w)).toHaveLength(1)
        })

        it('asks before the Cancel button closes a dialog with unsaved input, and stays open meanwhile', async () => {
            const w = mountShell({dirty: true}, {}, actions)
            await w.get('.chrome-bar--bottom .dialog-dismiss').trigger('click')
            expect(askedToDiscard(w)).toBe(true)
            expect(closeCalls(w)).toHaveLength(0)
        })

        it('asks before the header close button closes it, too', async () => {
            const w = mountShell({dirty: true}, {}, actions)
            await w.get('.chrome-bar--top button').trigger('click')
            expect(closeCalls(w)).toHaveLength(0)
            expect(askedToDiscard(w)).toBe(true)
        })

        it('asks when the dialog itself asks to close (a click outside, Escape)', async () => {
            const w = mountShell({dirty: true}, {}, actions)
            w.findComponent(VDialogStub).vm.$emit('update:modelValue', false)
            await w.vm.$nextTick()
            expect(closeCalls(w)).toHaveLength(0)
            expect(askedToDiscard(w)).toBe(true)
        })

        // a date field only takes what was typed when it is left: Escape from inside it must not close over that text
        it('lets the focused field commit what was typed before deciding whether there is something to lose', async () => {
            const w = mountShell({dirty: false}, {}, {...actions, default: '<input data-test="field"/>'})
            document.body.appendChild(w.element)
            const field = w.get('[data-test="field"]').element as HTMLInputElement
            field.addEventListener('blur', () => { void w.setProps({dirty: true}) })
            field.focus()

            w.findComponent(VDialogStub).vm.$emit('update:modelValue', false)
            await flushPromises()

            expect(closeCalls(w)).toHaveLength(0)
            expect(askedToDiscard(w)).toBe(true)
            w.unmount()
        })

        it('stays open when the discard is declined, and asks again the next time', async () => {
            const w = mountShell({dirty: true}, {}, actions)
            const question = () => w.findComponent({name: 'ActionConfirmDialog'})
            const cancel = () => w.get('.chrome-bar--bottom .dialog-dismiss').trigger('click')

            await cancel()
            await flushPromises()
            await question().get('.dialog-dismiss').trigger('click')
            await flushPromises()
            expect(closeCalls(w)).toHaveLength(0)

            await cancel()
            await flushPromises()
            ;(question().vm as any).confirm()
            await flushPromises()
            expect(closeCalls(w)).toHaveLength(1)
        })

        it('closes once the discard is confirmed', async () => {
            const w = mountShell({dirty: true}, {}, actions)
            await w.get('.chrome-bar--bottom .dialog-dismiss').trigger('click')
            ;(w.findComponent({name: 'ActionConfirmDialog'}).vm as any).confirm()
            await w.vm.$nextTick()
            expect(closeCalls(w)).toHaveLength(1)
        })
    })
})
