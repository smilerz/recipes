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
vi.mock('vue-router', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useRouter: () => ({push: vi.fn()}),
}))

const partialUpdate = vi.hoisted(() => vi.fn())
const addError = vi.hoisted(() => vi.fn())
vi.mock('@/openapi', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    ApiApi: class { apiAutomationPartialUpdate = partialUpdate },
}))
vi.mock('@/stores/MessageStore', async (importOriginal) => ({
    ...(await importOriginal<any>()),
    useMessageStore: () => ({addError, addPreparedMessage: vi.fn()}),
}))

import {computed, ref} from 'vue'
import {AUTOMATION_FILTER_DEFS, AUTOMATION_ACTION_DEFS} from '@/composables/modellist/AutomationList'
import {useModelListActions} from '@/composables/modellist/useModelListActions'
import {getGenericModelFromString, type GenericModel} from '@/types/Models'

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

    /** runs the toggle as the list page does, noting what the row shows each time the page is told of it */
    function runToggle(item: any) {
        const model = getGenericModelFromString('Automation', (key: string) => key) as GenericModel
        const shown: boolean[] = []
        const {executeAction} = useModelListActions(
            computed(() => model.model), ref(model) as any, ref('Automation'), undefined,
            (row) => shown.push(row.disabled))
        return {done: executeAction('toggle-disabled', item), shown}
    }

    it('shows the flipped disabled state at once and saves it', async () => {
        for (const disabled of [false, true]) {
            let saved: (v: unknown) => void = () => {}
            partialUpdate.mockReturnValue(new Promise(resolve => { saved = resolve }))
            const item = {id: 6, disabled} as any
            const {done, shown} = runToggle(item)
            expect(item.disabled).toBe(!disabled)
            expect(shown).toEqual([!disabled])
            expect(partialUpdate).toHaveBeenLastCalledWith({id: 6, patchedAutomation: {disabled: !disabled}})

            saved({})
            await done

            expect(item.disabled).toBe(!disabled)
            expect(shown).toEqual([!disabled])
        }
        expect(addError).not.toHaveBeenCalled()
    })

    it('puts the state back and says so when saving it fails', async () => {
        const failure = new Error('no')
        partialUpdate.mockRejectedValue(failure)
        const item = {id: 6, disabled: false} as any

        const {done, shown} = runToggle(item)
        await done

        expect(item.disabled).toBe(false)
        expect(shown).toEqual([true, false])
        expect(addError.mock.calls).toEqual([['UPDATE_ERROR', failure]])
    })

    it('reads its toggle state and colour from disabled', () => {
        expect([toggle.isActive!({disabled: true} as any), toggle.isActive!({disabled: false} as any)]).toEqual([true, false])
        expect([toggle.colorResolver!({disabled: true} as any), toggle.colorResolver!({disabled: false} as any)]).toEqual(['error', 'success'])
    })
})
