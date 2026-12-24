import {fileURLToPath, pathToFileURL, URL} from 'node:url'

import {readdirSync} from "fs"
import {resolve, join, sep} from "path"

import {defineConfig} from 'vite'
import type {Plugin} from 'vite'
import vue from '@vitejs/plugin-vue'
import vuetify, {transformAssetUrls} from 'vite-plugin-vuetify'
import {VitePWA} from "vite-plugin-pwa";
import type {PluginModule} from "./src/types/Plugins.ts";
import {readFileSync, existsSync} from "node:fs";
import {basename, extname} from "node:path";

// https://vitejs.dev/config/
export default defineConfig(async ({command, mode, isSsrBuild, isPreview}) => {
    const buildInputs = await collectBuildInputs()
    const entries = ['src/apps/tandoor/main.ts'].concat(buildInputs)
    // `yarn dev:bundled`: the dev server bundles the app once and serves it in a handful of files instead of one request per module (about 700)
    const bundledDev = command === 'serve' && process.env.VITE_BUNDLED_DEV === '1'

    return {
        base: mode == 'development' ? '/static/vue3/' : './',
        plugins: [
            localeCoveragePlugin(),
            vue({
                template: {transformAssetUrls}
            }),
            vuetify({
                autoImport: true,
            }),
            VitePWA({
                //registerType: 'autoUpdate',
                strategies: 'injectManifest',
                srcDir: 'src',
                filename: 'service-worker.ts',
            }),
            ...(bundledDev ? [bundledDevCompatPlugin(entries)] : []),
        ],
        resolve: {
            alias: {
                '@': fileURLToPath(new URL('./src', import.meta.url)),
                vue: fileURLToPath(new URL("./node_modules/vue/dist/vue.esm-bundler.js", import.meta.url)),
            },
            extensions: ['.js', '.json', '.jsx', '.mjs', '.ts', '.tsx', '.vue',],
            preserveSymlinks: true
        },
        clearScreen: false,
        build: {
            outDir: '../cookbook/static/vue3/',
            // generate manifest.json in outDir
            manifest: 'manifest.json',
            rollupOptions: {
                // overwrite default .html entry
                input: entries,
                output: {
                    // the libraries are named chunks that only change when a library does, so a release does not make browsers fetch them again
                    codeSplitting: {
                        groups: [
                            {name: 'vendor-vuetify', test: /node_modules[\\/]vuetify[\\/]/, priority: 30},
                            {name: 'vendor-vue', test: /node_modules[\\/](vue|@vue|vue-router|pinia|vue-i18n|@intlify)[\\/]/, priority: 20},
                        ],
                    },
                },
                experimental: {
                    // Since rolldown 1.3 (vite 8.4) this folds the chunks shared by the entry and the pages into the entry file:
                    // more to parse on first load, one file that changes with every release, and too big for the service worker
                    // to precache (which fails the build).
                    chunkOptimization: false,
                },
            },
        },
        optimizeDeps: {
            exclude: ['vue-simple-calendar'],
        },
        ...(bundledDev ? {experimental: {bundledDev: true}} : {}),
        server: {
            host: '0.0.0.0', // only needed to expose dev server to network bound IPs
            origin: 'http://localhost:5173',
        }
    }
})

/**
 * What the bundled dev server (experimental.bundledDev) does not do the way the module-per-request one does, for the pages Django serves:
 * - Django asks for the source entry (`{% vite_asset 'src/apps/tandoor/main.ts' %}`); the bundle has it as `assets/main.js`. It is a redirect, not
 *   a rewrite, because the entry imports its chunks relative to its own address.
 * - a component that points at a file in src/assets (the brand logo) gets its source path, which is no longer served.
 */
function bundledDevCompatPlugin(entries: string[]): Plugin {
    const prefix = '/static/vue3/'
    const bundleOf = new Map(entries.map(entry => [prefix + entry, prefix + 'assets/' + basename(entry).replace(/\.[tj]sx?$/, '.js')]))
    const mime: Record<string, string> = {'.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css'}
    return {
        name: 'bundled-dev-compat',
        apply: 'serve',
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const path = (req.url ?? '').split('?')[0]
                const bundle = bundleOf.get(path)
                if (bundle) {
                    res.statusCode = 302
                    res.setHeader('Location', bundle)
                    return res.end()
                }
                const assetsDir = resolve(import.meta.dirname, 'src/assets') + sep
                const asset = path.startsWith(prefix + 'src/assets/') ? resolve(import.meta.dirname, path.slice(prefix.length)) : undefined
                // resolve() has already folded any ".." away, so the test is where the file ended up: inside src/assets or not
                if (asset && asset.startsWith(assetsDir) && existsSync(asset) && mime[extname(asset)]) {
                    res.setHeader('Content-Type', mime[extname(asset)])
                    return res.end(readFileSync(asset))
                }
                next()
            })
        },
    }
}

/**
 * Minimum translation coverage (%) for a locale to appear in the language picker.
 * Locales below this threshold silently fall back to English.
 */
const LOCALE_MIN_COVERAGE = 25

/**
 * Vite plugin that computes translation coverage at build time and exposes
 * locale coverage data as `virtual:locale-coverage`.
 * Exports: { coverage: Record<filename, {fe, be}>, qualified: Set<filename>, minCoverage: number }
 */
function localeCoveragePlugin(): Plugin {
    const virtualModuleId = 'virtual:locale-coverage'
    const resolvedId = '\0' + virtualModuleId

    return {
        name: 'locale-coverage',
        resolveId(id) {
            if (id === virtualModuleId) return resolvedId
        },
        load(id) {
            if (id !== resolvedId) return

            // Frontend coverage: count non-empty keys vs en.json
            const localesDir = resolve(import.meta.dirname, 'src/locales')
            const en = JSON.parse(readFileSync(join(localesDir, 'en.json'), 'utf-8'))
            const totalKeys = Object.keys(en).length

            const coverage: Record<string, {fe: number, be: number}> = {}
            const qualified: string[] = []

            for (const file of readdirSync(localesDir)) {
                if (!file.endsWith('.json') || file === 'en.json') continue
                const data = JSON.parse(readFileSync(join(localesDir, file), 'utf-8'))
                const fe = Math.round(Object.values(data).filter(v => v !== '').length / totalKeys * 100)
                const filename = file.replace('.json', '')
                coverage[filename] = {fe, be: 0}
                if (fe >= LOCALE_MIN_COVERAGE) {
                    qualified.push(filename)
                }
            }

            // Backend coverage: count translated msgstr in .po files (referenced strings only)
            // Must match DIR_CODE_MAP from settings.py for Weblate/Django mismatches
            const beDirMap: Record<string, string> = {
                'hu_HU': 'hu',
                'zh_CN': 'zh_Hans',
            }
            const beLocaleDir = resolve(import.meta.dirname, '..', 'cookbook', 'locale')
            if (existsSync(beLocaleDir)) {
                for (const entry of readdirSync(beLocaleDir)) {
                    if (entry === 'en') continue  // skip source language
                    const poPath = join(beLocaleDir, entry, 'LC_MESSAGES', 'django.po')
                    if (!existsSync(poPath)) continue
                    const content = readFileSync(poPath, 'utf-8')

                    // Count referenced msgid/msgstr pairs (skip header and orphaned strings)
                    // Handles both single-line (msgstr "text") and multi-line (msgstr ""\n"text") formats
                    const blocks = content.split(/\n\n+/)
                    let referenced = 0, translated = 0
                    for (const block of blocks) {
                        if (block.includes('msgid ""') && block.includes('Project-Id')) continue
                        if (!(/^msgid ".+"/m).test(block)) continue
                        if (!(/#: /).test(block)) continue // skip orphaned (no source reference)
                        referenced++
                        // Extract all msgstr content: concatenate quoted strings after msgstr
                        const msgstrMatch = block.match(/^msgstr\s+"(.*)"([\s\S]*?)(?=\n\n|\n#|$)/m)
                        if (msgstrMatch) {
                            const firstLine = msgstrMatch[1]
                            const continuation = msgstrMatch[2] || ''
                            const extraLines = continuation.match(/^"(.+)"/gm) || []
                            const fullStr = firstLine + extraLines.map(l => l.slice(1, -1)).join('')
                            if (fullStr.length > 0) translated++
                        }
                    }
                    const be = referenced > 0 ? Math.round(translated / referenced * 100) : 0

                    // Map BE directory to FE filename (handles hu_HU→hu, zh_CN→zh_Hans)
                    const feKey = beDirMap[entry] || entry
                    if (coverage[feKey]) {
                        coverage[feKey].be = be
                    } else {
                        // Try case-insensitive match
                        const dirCode = feKey.replaceAll('_', '-').toLowerCase()
                        const feMatch = Object.keys(coverage).find(k =>
                            k.replaceAll('_', '-').toLowerCase() === dirCode
                        )
                        if (feMatch) {
                            coverage[feMatch].be = be
                        } else {
                            // BE-only locale (no FE file)
                            coverage[entry] = {fe: 0, be}
                        }
                    }
                }
            }

            return [
                `export const coverage = ${JSON.stringify(coverage)};`,
                `export const qualified = new Set(${JSON.stringify(qualified)});`,
                `export const minCoverage = ${LOCALE_MIN_COVERAGE};`,
            ].join('\n')
        }
    }
}

/**
 * function to load plugin configs and find additional build inputs
 */

async function collectBuildInputs() {
    try {
        const pluginsDir = resolve(import.meta.dirname, "src/plugins")
        const buildInputs: string[] = []

        for (const dir of readdirSync(pluginsDir, {withFileTypes: true})) {
            if (!dir.isDirectory() && !dir.isSymbolicLink()) continue

            const pluginPath = join(pluginsDir, dir.name, "plugin.ts")
            try {
                const code = readFileSync(pluginPath, "utf-8")
                // Regex to capture buildInputs: [ ... ]
                const match = code.match(/buildInputs\s*:\s*(\[[^\]]*\])/s)
                if (match) {
                    const arr = [eval][0](match[1]) as string[]
                    buildInputs.push(...arr)
                }
            } catch (err) {
                console.warn(`Failed to parse plugin at ${pluginPath}:`, err)
            }
        }

        console.log('Tandoor Plugin build inputs: ', buildInputs)
        return buildInputs
    } catch (err) {
        return []
    }
}


