import {describe, expect, it} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import ExternalRecipeViewer from '@/components/display/ExternalRecipeViewer.vue'

describe('ExternalRecipeViewer', () => {
    it('names the frame that shows a recipe\'s PDF, for a screen reader', async () => {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {ExternalRecipe: 'External recipe'}}, missingWarn: false, fallbackWarn: false})
        const w = mount(ExternalRecipeViewer, {props: {recipe: {id: 4, internal: false, steps: [], filePath: '/x/soup.pdf'} as any}, global: {plugins: [i18n]}})
        await w.vm.$nextTick()

        expect(w.get('iframe').attributes('title')).toBe('External recipe')
    })
})
