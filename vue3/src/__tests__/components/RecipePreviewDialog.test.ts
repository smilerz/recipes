import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { makeRecipeOverview } from '../factories'
import { createTestRouter } from '@/__tests__/testRouter'

import RecipePreviewDialog from '@/components/dialogs/RecipePreviewDialog.vue'

// the title bar is the real one; the overlay is replaced so the content renders in place, and the card has tests of its own
const VDialog = { name: 'VDialog', props: ['modelValue'], emits: ['update:modelValue'], template: '<div class="stub-dialog"><slot/></div>' }
const BookEntryCard = { name: 'BookEntryCard', props: ['recipeOverview'], template: '<div class="stub-book-entry-card"/>' }

function mountDialog(modelValue = true) {
    return mount(RecipePreviewDialog, {
        props: { recipe: makeRecipeOverview({ id: 42, name: 'Lemon Chicken' }), modelValue },
        global: {
            plugins: [createPinia(), createTestRouter(), createI18n({ legacy: false, locale: 'en', messages: { en: { Preview: 'Preview' } }, missingWarn: false, fallbackWarn: false })],
            stubs: { VDialog, BookEntryCard },
        },
    })
}

describe('RecipePreviewDialog', () => {
    it('titles the dialog "Preview", the recipe name is on the card inside', () => {
        const w = mountDialog()

        expect(w.get('.v-card-title').text()).toBe('Preview')
        expect(w.findComponent({ name: 'BookEntryCard' }).props('recipeOverview')).toMatchObject({ id: 42 })
    })

    it('passes whether it is open on to the dialog', async () => {
        const w = mountDialog(true)
        expect(w.findComponent({ name: 'VDialog' }).props('modelValue')).toBe(true)
        await w.setProps({ modelValue: false })
        expect(w.findComponent({ name: 'VDialog' }).props('modelValue')).toBe(false)
    })

    it('reports that it was closed by the dialog itself (the scrim or Escape)', () => {
        const w = mountDialog()
        w.findComponent({ name: 'VDialog' }).vm.$emit('update:modelValue', false)
        expect(w.emitted('update:modelValue')).toEqual([[false]])
    })

    it('reports closed when the close button of the title bar is pressed', async () => {
        const w = mountDialog()

        await w.get('.v-card-title button').trigger('click')

        expect(w.emitted('update:modelValue')).toEqual([[false]])
    })
})
