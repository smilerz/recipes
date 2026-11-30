/**
 * The badge that says a recipe is private and, when it is shared, with whom. Its `users` prop is an array of users.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {createPinia} from 'pinia'
import {createTestRouter} from '@/__tests__/testRouter'
import PrivateRecipeBadge from '@/components/display/PrivateRecipeBadge.vue'

describe('PrivateRecipeBadge', () => {
    afterEach(() => vi.restoreAllMocks())

    function mountBadge(props: Record<string, any> = {}) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {Private_Recipe: 'Private recipe'}}, missingWarn: false, fallbackWarn: false})
        return mount(PrivateRecipeBadge, {props, global: {plugins: [createPinia(), i18n, createTestRouter()]}})
    }

    it('shows a chip for each user the recipe is shared with', () => {
        const w = mountBadge({users: [{id: 1, displayName: 'Ana'}, {id: 2, displayName: 'Bo'}]})

        expect(w.findAll('.v-chip')).toHaveLength(2)
        expect(w.text()).toContain('Private recipe')
    })

    it('accepts a list of users without a prop-type warning', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

        mountBadge({users: [{id: 1, displayName: 'Ana'}]})

        expect(warn.mock.calls.filter(call => String(call[0]).includes('Prop type'))).toEqual([])
    })
})
