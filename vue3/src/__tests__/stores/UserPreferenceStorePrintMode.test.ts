/**
 * isPrintMode comes from the "print" query parameter, read with the real router.
 * Regression coverage written after the code, not test-first.
 */
import {beforeEach, describe, expect, it} from 'vitest'
import {createApp} from 'vue'
import {createPinia, setActivePinia} from 'pinia'
import {createMemoryHistory, createRouter} from 'vue-router'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

async function storeAt(url: string) {
    const router = createRouter({history: createMemoryHistory(), routes: [{path: '/', component: {template: '<div/>'}}]})
    const pinia = createPinia()
    const app = createApp({}).use(pinia).use(router)
    setActivePinia(pinia)
    await router.push(url)
    return {router, store: app.runWithContext(() => useUserPreferenceStore())}
}

describe('UserPreferenceStore isPrintMode', () => {
    beforeEach(() => localStorage.clear())

    it.each([['/?print=1', true], ['/?print=true', true], ['/', false]])('at %s is %s', async (url, expected) => {
        const {store} = await storeAt(url)

        expect(store.isPrintMode).toBe(expected)
    })

    it('follows the address when it changes', async () => {
        const {router, store} = await storeAt('/')

        await router.push('/?print=1')
        expect(store.isPrintMode).toBe(true)

        await router.push('/')
        expect(store.isPrintMode).toBe(false)
    })
})
