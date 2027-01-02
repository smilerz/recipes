/**
 * What the browser lays out from CSS alone, for the strips a phone keeps at the top and sides of its screen (status bar, notch, rounded corners).
 * jsdom computes no layout and knows no env(), so these pin the rules in the sources. Each is written so that it changes nothing with insets of 0.
 */
import {describe, expect, it} from 'vitest'
import app from '@/apps/tandoor/Tandoor.vue?raw'
import lightbox from '@/components/display/ImageLightbox.vue?raw'
import floatingBar from '@/components/common/ScrollFloatingBar.vue?raw'
import mealPlan from '@/components/display/MealPlanView.vue?raw'
import shopping from '@/components/display/ShoppingListView.vue?raw'

const TOP = 'env(safe-area-inset-top, 0px)'
const LEFT = 'env(safe-area-inset-left, 0px)'
const RIGHT = 'env(safe-area-inset-right, 0px)'

/** the declarations of the rule whose selector list holds `selector` */
function rule(source: string, selector: string): string {
    const css = source.slice(source.indexOf('<style')).replace(/<\/?style[^>]*>/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
    const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(m => m[1]!.split(',').some(s => s.trim() === selector))
    return found?.[2] ?? ''
}

describe('safe areas at the top and sides', () => {
    it.each([
        '.v-dialog--fullscreen > .v-overlay__content > .v-card',
        '.v-dialog--fullscreen > .v-overlay__content > form > .v-card',
    ])('a full-screen dialog keeps its scrolling card inside the top and side strips: %s', selector => {
        expect(rule(app, selector)).toContain(`border-width: ${TOP} ${RIGHT} 0 ${LEFT}`)
    })

    it('a bottom sheet stays inside the side strips and stops short of the top one', () => {
        expect(rule(app, '.v-bottom-sheet > .v-bottom-sheet__content.v-overlay__content > .v-card')).toContain(`border-width: 0 ${RIGHT} 0 ${LEFT}`)
        expect(rule(app, '.v-bottom-sheet > .v-bottom-sheet__content.v-overlay__content')).toContain(`max-height: calc(100% - max(48px, ${TOP}))`)
    })

    it('a tall dialog in the middle of the screen stops short of the top strip', () => {
        expect(rule(app, '.v-dialog:not(.v-dialog--fullscreen):not(.v-bottom-sheet) > .v-overlay__content')).toContain(`max-height: calc(100% - 2 * max(24px, ${TOP}))`)
    })

    it('a snackbar at the top is not pushed down twice: the layout already holds the strip', () => {
        expect(rule(app, '.v-snackbar.v-snackbar--top')).toContain('--v-snackbar-mobile-notch: 0px')
    })

    it.each([
        ['.v-app-bar .v-toolbar__content'],
        ['.app-bottom-nav .v-bottom-navigation__content'],
    ])('%s clears both side strips', selector => {
        expect(rule(app, selector)).toContain(`padding-left: ${LEFT}`)
        expect(rule(app, selector)).toContain(`padding-right: ${RIGHT}`)
    })

    it('the page clears the side strips where no drawer already does', () => {
        expect(rule(app, '.v-main.app-main')).toContain(`padding-left: max(var(--v-layout-left, 0px), ${LEFT})`)
        expect(rule(app, '.v-main.app-main')).toContain(`padding-right: max(var(--v-layout-right, 0px), ${RIGHT})`)
        expect(app).toContain('<v-main class="app-main">')
    })

    it('the drawers and floating buttons clear the strip on their side', () => {
        expect(rule(app, '.app-nav-drawer.v-navigation-drawer')).toContain(`padding-left: ${LEFT}`)
        expect(rule(app, '.v-navigation-drawer.v-navigation-drawer--right')).toContain(`padding-right: ${RIGHT}`)
        expect(rule(app, '.v-application .chrome-bar__compact.app-nav-peek')).toContain(`left: calc(6px + ${LEFT})`)
        expect(rule(floatingBar, '.scroll-floating-slot :deep(.chrome-bar__compact)')).toContain(`right: calc(12px + ${RIGHT})`)
    })

    it('the image viewer keeps its buttons out of the strips', () => {
        expect(rule(lightbox, '.lightbox-close')).toContain(`top: calc(16px + ${TOP})`)
        expect(rule(lightbox, '.lightbox-close')).toContain(`right: calc(16px + ${RIGHT})`)
        expect(rule(lightbox, '.lightbox-prev')).toContain(`left: calc(16px + ${LEFT})`)
        expect(rule(lightbox, '.lightbox-next')).toContain(`right: calc(16px + ${RIGHT})`)
    })

    it('the calendar that fills the screen gives up the height of the top strip', () => {
        expect(rule(mealPlan, '.calender-row')).toContain(`height: calc(100vh - 140px - ${TOP})`)
    })

    it('a category heading of the shopping list sticks below the top strip', () => {
        expect(rule(shopping, '.shopping-category-header')).toContain(`top: ${TOP}`)
    })
})
