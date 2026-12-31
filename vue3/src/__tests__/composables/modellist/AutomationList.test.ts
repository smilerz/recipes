// @vitest-environment node
/**
 * What the automation list's definitions do: the type filter's options and the enable/disable toggle. The definitions
 * themselves (labels, filters, sorts, actions, settings) are checked with every other model's in listDefs.test.ts.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest'
import {AutomationTypeEnum, type ApiAutomationListRequest} from '@/openapi'
import en from '@/locales/en.json'

vi.mock('vue-i18n', () => ({
    useI18n: () => ({t: (key: string) => key}),
}))

const partialUpdate = vi.hoisted(() => vi.fn())
const addError = vi.hoisted(() => vi.fn())
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { apiAutomationPartialUpdate = partialUpdate },
}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError}),
}))

import {AUTOMATION_FILTER_DEFS, AUTOMATION_ACTION_DEFS} from '@/composables/modellist/AutomationList'

describe('AutomationList behaviour', () => {
    const toggle = AUTOMATION_ACTION_DEFS.find(a => a.key === 'toggle-disabled')!

    beforeEach(() => {
        partialUpdate.mockReset()
        addError.mockReset()
    })

    it('offers every automation type as a filter option, each with a label', () => {
        const type = AUTOMATION_FILTER_DEFS.find(d => d.key === 'type')!
        expect(type.options!.map(o => o.value)).toEqual(Object.values(AutomationTypeEnum))
        expect(type.options!.filter(o => !(o.labelKey in en))).toEqual([])
    })

    // only the type filter: the list request has no `disabled` parameter (open defect), so nothing is claimed for that one
    it('names the type filter as the list request does', () => {
        const parameter: keyof ApiAutomationListRequest = 'type'
        expect(AUTOMATION_FILTER_DEFS.filter(d => d.type === 'select').map(d => d.key)).toEqual([parameter])
    })

    it('saves the flipped disabled state and then shows it', async () => {
        partialUpdate.mockResolvedValue({})
        for (const disabled of [false, true]) {
            const item = {id: 6, disabled} as any
            await toggle.handler!(item, {})
            expect(partialUpdate).toHaveBeenLastCalledWith({id: 6, patchedAutomation: {disabled: !disabled}})
            expect(item.disabled).toBe(!disabled)
        }
        expect(addError).not.toHaveBeenCalled()
    })

    it('keeps the state and says so when saving it fails', async () => {
        const failure = new Error('no')
        partialUpdate.mockRejectedValue(failure)
        const item = {id: 6, disabled: false} as any

        await toggle.handler!(item, {})

        expect(item.disabled).toBe(false)
        expect(addError.mock.calls).toEqual([['UPDATE_ERROR', failure]])
    })

    it('reads its toggle state and colour from disabled', () => {
        expect([toggle.isActive!({disabled: true} as any), toggle.isActive!({disabled: false} as any)]).toEqual([true, false])
        expect([toggle.colorResolver!({disabled: true} as any), toggle.colorResolver!({disabled: false} as any)]).toEqual(['error', 'success'])
    })
})
