import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { makeRecipeOverview } from '../factories'

import RecipePreviewDialog from '@/components/dialogs/RecipePreviewDialog.vue'

function mountDialog(modelValue = true) {
    return mount(RecipePreviewDialog, {
        props: { recipe: makeRecipeOverview({ id: 42, name: 'Lemon Chicken' }), modelValue },
        global: {
            plugins: [createPinia(), createI18n({ legacy: false, locale: 'en', messages: { en: { Preview: 'Preview' } }, missingWarn: false, fallbackWarn: false })],
            stubs: {
                VDialog: { name: 'VDialog', props: ['modelValue'], emits: ['update:modelValue'], template: '<div class="stub-dialog"><slot/></div>' },
                VClosableCardTitle: { name: 'VClosableCardTitle', props: ['title', 'modelValue'], emits: ['update:modelValue'], template: '<div class="stub-title">{{ title }}</div>' },
                BookEntryCard: { name: 'BookEntryCard', props: ['recipeOverview'], template: '<div class="stub-book-entry-card"/>' },
            },
        },
    })
}

describe('RecipePreviewDialog', () => {
    it('titles the dialog "Preview", the recipe name is on the card inside', () => {
        expect(mountDialog().find('.stub-title').text()).toBe('Preview')
    })

    it('shows the recipe in the book card', () => {
        const card = mountDialog().findComponent({ name: 'BookEntryCard' })
        expect(card.exists()).toBe(true)
        expect(card.props('recipeOverview')).toMatchObject({ id: 42 })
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

    it('reports that it was closed from the title bar', async () => {
        const w = mountDialog()
        w.findComponent({ name: 'VClosableCardTitle' }).vm.$emit('update:modelValue', false)
        expect(w.emitted('update:modelValue')).toEqual([[false]])
    })
})

describe('RecipePreviewDialog with its real title bar', () => {
    it('reports closed when the close button of the title bar is pressed', async () => {
        const w = mount(RecipePreviewDialog, {
            props: {recipe: makeRecipeOverview({id: 42}), modelValue: true},
            global: {
                plugins: [createPinia(), createI18n({legacy: false, locale: 'en', messages: {en: {Preview: 'Preview'}}, missingWarn: false, fallbackWarn: false})],
                stubs: {VDialog: {template: '<div><slot/></div>'}, BookEntryCard: true},
            },
        })
        expect(w.get('.v-card-title').text()).toContain('Preview')

        await w.get('.v-card-title button').trigger('click')

        expect(w.emitted('update:modelValue')).toEqual([[false]])
    })
})
