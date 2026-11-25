// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { resolveMealplanShoppingAction } from '@/utils/mealplan_shopping'

// a new meal plan's "add to shopping" intent always resolves to the editable preview
describe('resolveMealplanShoppingAction', () => {
    it('does nothing when the user does not want shopping', () => {
        expect(resolveMealplanShoppingAction(false)).toEqual({ addshopping: false, openPreview: false })
    })

    it('opens the editable preview when the user wants shopping', () => {
        expect(resolveMealplanShoppingAction(true)).toEqual({ addshopping: false, openPreview: true })
    })
})
