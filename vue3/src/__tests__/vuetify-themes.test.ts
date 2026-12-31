// @vitest-environment node
/**
 * Guards the Bootswatch-derived themes: every theme the CosmeticSettings selector
 * exposes must define ALL colour tokens the base "light" theme has — otherwise the
 * app's custom tokens (the tandoor nav, …) fall back to
 * undefined and buttons/nav lose their colour under that theme. Also guards that the
 * store's THEME_MAP-able set (the enum values the selector offers) each have a theme.
 */
import {describe, it, expect} from 'vitest'
import {vuetifyOptions} from '@/vuetify'
import {THEME_MAP} from '@/stores/UserPreferenceStore'

const themes: Record<string, {colors: Record<string, string>}> = vuetifyOptions.theme.themes as any
// The base theme defines the canonical token set every theme must cover.
const requiredTokens = Object.keys(themes.light.colors)

// Vuetify theme names introduced for the Bootswatch palettes.
const NEW_THEMES = ['cerulean', 'flat', 'midnight', 'slate']

describe('vuetify themes', () => {
    for (const name of NEW_THEMES) {
        it(`${name} defines every colour token the base theme has`, () => {
            expect(themes[name], `theme "${name}" is missing`).toBeDefined()
            const missing = requiredTokens.filter(t => !(t in themes[name].colors))
            expect(missing, `${name} missing tokens`).toEqual([])
        })
    }

    it('every theme THEME_MAP offers maps to a defined Vuetify theme', () => {
        for (const vName of Object.values(THEME_MAP)) {
            expect(themes[vName], `THEME_MAP maps to undefined theme "${vName}"`).toBeDefined()
        }
    })

    it.each(NEW_THEMES)('%s is flagged dark exactly when its background is dark', (name) => {
        const hex = themes[name].colors.background
        const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
        expect((themes[name] as any).dark).toBe(0.2126 * r + 0.7152 * g + 0.0722 * b < 128)
    })

    it('dark palettes are flagged dark for correct on-* contrast', () => {
        expect((themes.midnight as any).dark).toBe(true)
        expect((themes.slate as any).dark).toBe(true)
        expect((themes.cerulean as any).dark).toBe(false)
        expect((themes.flat as any).dark).toBe(false)
    })
})

// A colour has one name: the theme decides how it looks, so a screen names only what a theme defines.
const sources = import.meta.glob(['../**/*.vue', '../**/*.ts', '!../__tests__/**', '!../openapi/**', '!../locales/**'],
    {query: '?raw', import: 'default', eager: true}) as Record<string, string>

// Vuetify's own: the surfaces behind content, and white for controls drawn over a photograph
const BUILT_IN = ['surface', 'background', 'transparent', 'white']

function colourNames(text: string): string[] {
    const code = text.replace(/<!--[\s\S]*?-->/g, '')
    const literal = [
        ...code.matchAll(/(?<![\w:])(?:base-|confirm-|submit-|bg-)?color="([a-z-]+)"/g),
        ...code.matchAll(/(?<!contextMenu)[cC]olor:\s*'([a-z-]+)'/g),
        ...code.matchAll(/[cC]olor:\s*\{[^}]*default:\s*'([a-z-]+)'/g),
    ].map(m => m[1])
    const bound = [...code.matchAll(/:(?:base-|bg-)?color="([^"]*)"/g)]
        .flatMap(m => [...m[1].matchAll(/(?:[?:]|\|\|)\s*'([a-z-]+)'/g)].map(n => n[1]))
    return [...literal, ...bound]
}

describe('theme colour names', () => {
    it('no theme gives a colour a second name for an action', () => {
        for (const [name, theme] of Object.entries(themes)) {
            const seconds = ['save', 'create', 'edit', 'delete', 'cancel'].filter(t => t in theme.colors)
            expect(seconds, `theme "${name}"`).toEqual([])
        }
    })

    it('screens name only colours the theme defines', () => {
        const allowed = new Set([...requiredTokens, ...BUILT_IN])
        const unknown = Object.entries(sources).flatMap(([path, text]) =>
            colourNames(text).filter(c => !allowed.has(c)).map(c => `${path.replace(/^\.\.\//, '')}: ${c}`))
        expect(unknown).toEqual([])
    })
})
