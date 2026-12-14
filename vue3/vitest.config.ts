import { fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import vuetify from 'vite-plugin-vuetify'

export default defineConfig({
    plugins: [
        vue(),
        // Same auto-import as the production build: each file imports only the Vuetify components its templates use.
        vuetify({ autoImport: true }),
    ],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
        },
    },
    test: {
        environment: 'jsdom',
        globals: true,
        setupFiles: ['./vitest.setup.ts'],
        include: ['src/**/__tests__/**/*.test.ts'],
        exclude: ['node_modules', 'dist'],
        // Use child-process pool instead of worker_threads to avoid the
        // "Closing rpc while onUserConsoleLog was pending" teardown race
        // that floods the workers with Vue resolve-component warnings under
        // CI load. Forks have isolated stdio so the race doesn't surface.
        pool: 'forks',
        // The default 5s is too tight for this suite: tests that mount a whole page (SearchPage.test.ts mounts the page for each of its
        // 82 tests) take about a second alone, but several seconds in a full run, where one process per core runs with coverage
        // instrumentation (measured: SearchPage tests median 3.2s, max 7s; the slowest elsewhere 4.2s). Past the limit a test fails as a
        // timeout, and its unfinished body keeps running inside the next test, so one slow test can fail the one after it as well.
        testTimeout: 20000,
        // `yarn test:changed` runs only the tests that import a changed file. A change to the shared setup reaches every test
        // without being imported by one, so it has to run everything, as a config or package.json change already does.
        forceRerunTriggers: [...configDefaults.forceRerunTriggers, '**/vitest.setup*.ts'],
        // Node 24+ enables a native `localStorage` global by default (no --localstorage-file
        // configured), which @vue/devtools-kit probes on Vue app init, printing a
        // "--localstorage-file was provided without a valid path" warning on every worker.
        // Disabling it here just drops back to jsdom's own localStorage polyfill for tests.
        execArgv: ['--no-experimental-webstorage'],
        server: {
            deps: {
                inline: ['vuetify'],
            },
        },
        coverage: {
            reporter: ['text', 'lcov'],
            // Report files no test imports too (at 0%); otherwise a new untested file is absent
            // from lcov.info and the diff-coverage check on PRs would silently skip it.
            include: ['src/**/*.{ts,vue}'],
            exclude: [
                'src/openapi/**',
                'src/__tests__/**',
                'node_modules/**',
            ],
        },
    },
})
