import {describe, expect, it} from 'vitest'
import {discardChangesQuestion} from '@/composables/useLeaveGuard'

describe('discardChangesQuestion', () => {
    it('is a warning that asks to confirm leaving unsaved input', () => {
        expect(discardChangesQuestion(key => `t:${key}`)).toEqual({title: 't:Confirm', message: 't:WarnPageLeave', confirmLabel: 't:Confirm', confirmColor: 'warning'})
    })
})
