/**
 * #2: Remove/Move/Edit were three separate booking modes with duplicated "which fields changed"
 * PATCH logic. Collapsed into a single 'edit' mode with two tabs (Amount, Location) — one Save
 * patches only whichever fields actually changed, on either tab. editInventory() now owns both
 * the amount/unit patch (former #9 behavior) and the location/subLocation patch + freeze/thaw
 * recompute toast (former moveInventory() behavior).
 */
import {describe, it, expect, beforeEach, vi} from 'vitest'
import {mount, flushPromises} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {apiMock, resetApiMock} from '@/__tests__/api-mock'

vi.mock('@/openapi', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/openapi')>()
    return {...actual, ApiApi: class {constructor() { return apiMock }}}
})

vi.mock('vue-i18n', async (importOriginal) => ({
    ...(await importOriginal<typeof import('vue-i18n')>()),
    useI18n: () => ({t: (key: string) => key}),
}))

const {addMessageMock, addErrorMock} = vi.hoisted(() => ({addMessageMock: vi.fn(), addErrorMock: vi.fn()}))
vi.mock('@/stores/MessageStore', async (imp) => ({
    ...(await imp<any>()),
    useMessageStore: () => ({addError: addErrorMock, addPreparedMessage: vi.fn(), addMessage: addMessageMock}),
}))

vi.mock('vue-router', () => ({
    useRoute: () => ({query: {}}),
    useRouter: () => ({push: vi.fn().mockResolvedValue(undefined)}),
}))

vi.mock('@vueuse/router', () => ({
    useRouteQuery: () => ({value: false}),
}))

vi.mock('@vueuse/core', async (importOriginal) => {
    const {ref} = await import('vue')
    return {
        ...(await importOriginal<typeof import('@vueuse/core')>()),
        useStorage: (_key: string, defaultValue: any) => ref(defaultValue),
    }
})

import PantryBookingDialog from '@/components/dialogs/PantryBookingDialog.vue'

function mountDialog(inventoryEntryId: number, bookingMode: string = 'edit') {
    const pinia = createPinia()
    setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    return mount(PantryBookingDialog, {
        props: {modelValue: true, bookingMode, inventoryEntryId},
        global: {
            plugins: [pinia, i18n],
            stubs: {
                ModelSelect: {template: '<div class="stub-model-select"/>'},
                ModelEditDialog: {template: '<div class="stub-model-edit-dialog"/>'},
                ClosableHelpAlert: {template: '<div class="stub-help-alert"/>'},
                VClosableCardTitle: {template: '<div class="stub-title"/>'},
                ExpiryPresetDialog: {template: '<div class="stub-freezer-dialog"/>'},
            },
        },
    })
}

describe('PantryBookingDialog - edit mode Location tab (freeze/thaw recompute toast)', () => {
    beforeEach(() => {
        resetApiMock()
        addMessageMock.mockClear()
    })

    it('shows an info toast when an edit recomputes expires (freezer transition)', async () => {
        const entry = {
            id: 5, food: {id: 1, name: 'Peas'}, unit: null, amount: 1,
            inventoryLocation: {id: 1, name: 'Freezer', isFreezer: true},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(5)
        await flushPromises()

        ;(w.vm as any).inventoryLocation = {id: 2, name: 'Pantry', isFreezer: false}
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry, inventoryLocation: {id: 2, name: 'Pantry', isFreezer: false}, expires: new Date('2026-08-13')})
        ;(w.vm as any).editInventory()
        await flushPromises()

        expect(addMessageMock).toHaveBeenCalled()
        expect(addMessageMock.mock.calls).toEqual([['info', {title: 'Expires', text: 'OpenedExpiryUpdated'}, 4000]])

        w.unmount()
    })

    // Regression: a full PUT of the whole entry always resent the old `expires`, which the
    // backend reads as "the caller explicitly set it" and permanently defeats the freeze/thaw
    // recompute — even on a genuine freezer<->fridge move. The fix moved this to a partial
    // update that sends only the fields that changed, with `expires` never present in the payload.
    it('sends a partial update that omits expires, not a full PUT of the whole entry', async () => {
        const entry = {
            id: 5, food: {id: 1, name: 'Peas'}, unit: null, amount: 1,
            inventoryLocation: {id: 1, name: 'Freezer', isFreezer: true},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(5)
        await flushPromises()

        ;(w.vm as any).inventoryLocation = {id: 2, name: 'Pantry', isFreezer: false}
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry, inventoryLocation: {id: 2, name: 'Pantry', isFreezer: false}, expires: new Date('2026-08-13')})
        ;(w.vm as any).editInventory()
        await flushPromises()

        expect(apiMock.apiInventoryEntryUpdate).not.toHaveBeenCalled()
        expect(apiMock.apiInventoryEntryPartialUpdate).toHaveBeenCalledTimes(1)
        const [call] = apiMock.apiInventoryEntryPartialUpdate.mock.calls
        expect(call[0].id).toBe(5)
        expect(call[0].patchedInventoryEntry).not.toHaveProperty('expires')
        expect(call[0].patchedInventoryEntry.inventoryLocation).toEqual({id: 2, name: 'Pantry', isFreezer: false})

        w.unmount()
    })

    it('does not show the recompute toast when expires is unchanged by the edit', async () => {
        const entry = {
            id: 5, food: {id: 1, name: 'Peas'}, unit: null, amount: 1,
            inventoryLocation: {id: 1, name: 'Pantry A', isFreezer: false},
            expires: new Date('2026-08-13'), subLocation: '',
        }
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(5)
        await flushPromises()

        ;(w.vm as any).inventoryLocation = {id: 2, name: 'Pantry B', isFreezer: false}
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry, inventoryLocation: {id: 2, name: 'Pantry B', isFreezer: false}, expires: new Date('2026-08-13')})
        ;(w.vm as any).editInventory()
        await flushPromises()

        expect(addMessageMock).not.toHaveBeenCalled()

        w.unmount()
    })
})

// #9: a pantry entry could only be subtracted from (remove) or relocated (move) — there was no
// way to directly correct its amount or unit. editInventory() PATCHes only those two fields on
// the Amount tab, reusing the same never-touch-expires pattern as the Location tab above.
describe('PantryBookingDialog - edit mode Amount tab (#9: direct amount/unit edit)', () => {
    beforeEach(() => {
        resetApiMock()
        addMessageMock.mockClear()
    })

    it('sends a partial update with only the changed amount/unit, omitting expires and location', async () => {
        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(7)
        await flushPromises()

        expect((w.vm as any).amount).toBe(2)

        ;(w.vm as any).amount = 5
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({...entry, amount: 5})
        ;(w.vm as any).editInventory()
        await flushPromises()

        expect(apiMock.apiInventoryEntryUpdate).not.toHaveBeenCalled()
        expect(apiMock.apiInventoryEntryPartialUpdate).toHaveBeenCalledTimes(1)
        const [call] = apiMock.apiInventoryEntryPartialUpdate.mock.calls
        expect(call[0].id).toBe(7)
        expect(call[0].patchedInventoryEntry).toEqual({amount: 5})

        w.unmount()
    })

    // Consume moved into the Edit dialog per feedback (not a new per-row icon) — a one-click
    // shortcut that sets Amount to 0 (Save then patches it same as any other amount edit).
    it('the Consume button zeroes the Amount field, ready for Save', async () => {
        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(7)
        await flushPromises()

        expect((w.vm as any).amount).toBe(2)

        const consumeBtn = document.body.querySelector('[data-test="consume-lot-btn"]') as HTMLElement
        expect(consumeBtn).not.toBeNull()
        consumeBtn.click()
        await flushPromises()

        expect((w.vm as any).amount).toBe(0)

        w.unmount()
    })

    it('sends nothing (no API call) when neither amount, unit, nor location changed', async () => {
        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(7)
        await flushPromises()

        ;(w.vm as any).editInventory()
        await flushPromises()

        expect(apiMock.apiInventoryEntryPartialUpdate).not.toHaveBeenCalled()

        w.unmount()
    })
})

const selectedTab = () => document.body.querySelector('.v-tab--selected')?.textContent?.trim()
const openTab = async (name: string) => {
    ;([...document.body.querySelectorAll('.v-tab')].find(t => t.textContent!.trim() === name) as HTMLElement).click()
    await flushPromises()
}
/** what the field with this label holds; undefined when it is not drawn */
const inputValue = (label: string) => ([...document.body.querySelectorAll('.v-input')]
    .find(i => i.querySelector('.v-label')?.textContent?.trim() === label)?.querySelector('input') as HTMLInputElement | undefined)?.value
const stockLine = () => document.body.querySelector('[data-test="consume-lot-btn"]')!.previousElementSibling!.textContent!.replace(/\s+/g, ' ').trim()

// #2: the point of consolidating into one Edit mode with tabs is that a single Save patches
// whatever changed regardless of which tab it was touched on.
describe('PantryBookingDialog - edit mode consolidation (#2)', () => {
    beforeEach(() => {
        resetApiMock()
        addMessageMock.mockClear()
    })

    it('defaults to the Amount tab when the dialog opens', async () => {
        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(7)
        await flushPromises()

        expect((w.vm as any).editTab).toBe('amount')
        const drawn = () => [selectedTab(), document.body.querySelector('[data-test="consume-lot-btn"]') !== null, inputValue('SubLocation')]
        expect(drawn()).toEqual(['Amount', true, undefined])

        // and again after the user had gone to another tab and closed it
        await openTab('InventoryLocation')
        expect(selectedTab()).toBe('InventoryLocation')
        await w.setProps({modelValue: false})
        await w.setProps({modelValue: true})
        await flushPromises()
        expect(drawn()).toEqual(['Amount', true, undefined])

        w.unmount()
    })

    it('a single save patches both amount and location when both were changed', async () => {
        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(7)
        await flushPromises()

        ;(w.vm as any).amount = 5
        ;(w.vm as any).inventoryLocation = {id: 2, name: 'Freezer', isFreezer: true}
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue({
            ...entry, amount: 5, inventoryLocation: {id: 2, name: 'Freezer', isFreezer: true},
        })
        ;(w.vm as any).editInventory()
        await flushPromises()

        expect(apiMock.apiInventoryEntryPartialUpdate).toHaveBeenCalledTimes(1)
        const [call] = apiMock.apiInventoryEntryPartialUpdate.mock.calls
        expect(call[0].patchedInventoryEntry).toEqual({
            amount: 5,
            inventoryLocation: {id: 2, name: 'Freezer', isFreezer: true},
        })

        w.unmount()
    })

    it('tracks the original amount/unit on entry selection, for the before/after caption', async () => {
        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(7)
        await flushPromises()

        expect((w.vm as any).entryOriginalAmount).toBe(2)
        expect((w.vm as any).amountChanged).toBe(false)

        ;(w.vm as any).amount = 5
        await flushPromises()

        expect((w.vm as any).amountChanged).toBe(true)
        expect((w.vm as any).entryOriginalAmount).toBe(2)
        expect(stockLine()).toBe('InStock: 2 g → 5 g')

        // the unit is tracked on its own: the amount back where it was, another unit
        ;(w.vm as any).amount = 2
        await flushPromises()
        expect(stockLine()).toBe('InStock: 2 g')
        ;(w.vm as any).unit = {id: 2, name: 'kg'}
        await flushPromises()
        expect(stockLine()).toBe('InStock: 2 g → 2 kg')

        w.unmount()
    })

    // Reconsidered post-UAT: Location/SubLocation starting blank on entry selection (matching the
    // old Move behavior) was judged counter-intuitive — a user editing a lot expects to see where
    // it currently is.
    it('pre-populates inventoryLocation/subLocation with the entry\'s own current values on selection', async () => {
        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: new Date('2027-01-01'), subLocation: 'Top Shelf',
        }
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(7)
        await flushPromises()

        expect((w.vm as any).inventoryLocation).toEqual({id: 1, name: 'Pantry', isFreezer: false})
        expect((w.vm as any).subLocation).toBe('Top Shelf')
        await openTab('InventoryLocation')
        expect(inputValue('SubLocation')).toBe('Top Shelf')

        w.unmount()
    })

    it('hides the CodeHelp alert in Edit mode', async () => {
        const entry = {
            id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false},
            expires: new Date('2027-01-01'), subLocation: '',
        }
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(entry)
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(7, 'edit')
        await flushPromises()

        // v-dialog content teleports to document.body, outside wrapper.element — query the document.
        expect(document.body.querySelector('.stub-help-alert')).toBeNull()
        // the edit form is drawn, so the alert is left out of it rather than the whole form being absent
        expect(document.body.querySelector('[data-test="consume-lot-btn"]')).not.toBeNull()
        expect(inputValue('Code')).toBeUndefined()

        w.unmount()
    })

    it('shows the CodeHelp alert in Add mode', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(0, 'add')
        await flushPromises()

        expect(document.body.querySelector('.stub-help-alert')).not.toBeNull()
        expect(document.body.querySelectorAll('.stub-help-alert')).toHaveLength(1)
        expect(inputValue('Code')).toBe('')

        w.unmount()
    })

    // Phase 3 consolidation: the dialog previously showed the snowflake freezer-expiry button
    // unconditionally in Add mode. InventoryBookingPage.vue already gated it on
    // inventoryLocation.isFreezer (a defect fix from earlier this session) — unifying the shared
    // form fields means the dialog now matches.
    it('only shows the freezer-expiry (snowflake) button on Expires when the selected location is a freezer', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        const w = mountDialog(0, 'add')
        await flushPromises()

        expect(document.body.querySelector('[data-test="freezer-expiry-btn"]')).toBeNull()

        ;(w.vm as any).inventoryLocation = {id: 1, name: 'Pantry', isFreezer: false}
        await flushPromises()
        expect(document.body.querySelector('[data-test="freezer-expiry-btn"]')).toBeNull()

        ;(w.vm as any).inventoryLocation = {id: 2, name: 'Freezer', isFreezer: true}
        await flushPromises()
        expect(document.body.querySelector('[data-test="freezer-expiry-btn"]')).not.toBeNull()

        w.unmount()
    })
})

// Phase 4 of the InventoryBookingPage/PantryBookingDialog consolidation: characterization tests
// for the post-Add confirm step, which had zero prior coverage in this file (only the page's
// equivalent got tests, in Phase 2). Written against the CURRENT (pre-extraction) code to lock in
// behavior before InventoryEntryConfirmStep.vue is extracted — the "does this need a test" rubric's
// characterization-test path, not TDD, since there's no bug being fixed here.
describe('PantryBookingDialog - post-Add confirm step (copy-picker)', () => {
    beforeEach(() => {
        resetApiMock()
        addMessageMock.mockClear()
    })

    it('a successful Add switches to confirm mode with the created entry', async () => {
        const created = {
            id: 9, food: {id: 1, name: 'Rice'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: null, code: 'ABC', subLocation: '',
        }
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        apiMock.apiInventoryEntryCreate.mockResolvedValue(created)
        const w = mountDialog(0, 'add')
        await flushPromises()

        ;(w.vm as any).food = created.food
        ;(w.vm as any).save()
        await flushPromises()

        expect((w.vm as any).bookingMode).toBe('confirm')
        expect((w.vm as any).bookingConfirmEntry).toEqual(created)

        w.unmount()
    })

    it('copyConfirmEntry() copies only the selected fields onto a reset form and returns to Add mode', async () => {
        const created = {
            id: 9, food: {id: 1, name: 'Rice'}, unit: {id: 1, name: 'g'}, amount: 2,
            inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: null, code: 'ABC', subLocation: 'Top Shelf',
        }
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        apiMock.apiInventoryEntryCreate.mockResolvedValue(created)
        const w = mountDialog(0, 'add')
        await flushPromises()

        ;(w.vm as any).save()
        await flushPromises()

        ;(w.vm as any).selectedCopyOptions = ['inventoryLocation']
        ;(w.vm as any).copyConfirmEntry()
        await flushPromises()

        expect((w.vm as any).inventoryLocation).toEqual(created.inventoryLocation)
        expect((w.vm as any).food).toBeNull()
        expect((w.vm as any).bookingMode).toBe('add')

        w.unmount()
    })
})

// a dialog's buttons are in its footer bar, not in the middle of its body
describe('PantryBookingDialog footer', () => {
    beforeEach(() => {
        resetApiMock()
        document.body.innerHTML = ''
    })

    const footer = () => document.body.querySelector('.chrome-bar--bottom')?.textContent ?? ''

    it('has Save in the footer while booking, and Copy and Close once a lot was added', async () => {
        const w = mountDialog(undefined as unknown as number, 'add')
        await flushPromises()
        expect(footer()).toContain('Save')

        ;(w.vm as any).bookingMode = 'confirm'
        ;(w.vm as any).bookingConfirmEntry = {id: 1, code: 'A', amount: 1, food: {id: 1, name: 'Flour'}, inventoryLocation: {id: 1, name: 'Pantry'}}
        await flushPromises()

        expect(footer()).toContain('Copy')
        expect(footer()).toContain('Close')
        expect(footer()).not.toContain('Save')
        w.unmount()
    })
})

describe('PantryBookingDialog - Save pressed twice', () => {
    beforeEach(() => resetApiMock())

    it('creates one lot, not two', async () => {
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        apiMock.apiInventoryEntryCreate.mockReturnValue(new Promise(() => {}))
        const w = mountDialog(undefined as any, 'add')
        await flushPromises()

        ;(w.vm as any).save()
        ;(w.vm as any).save()

        expect(apiMock.apiInventoryEntryCreate).toHaveBeenCalledTimes(1)
        w.unmount()
    })
})

describe('PantryBookingDialog - what the dialog does around the form', () => {
    const lot = (id: number, amount: number) => ({
        id, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount,
        inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: null, subLocation: '',
    })
    const pressSave = async () => {
        const save = [...document.body.querySelectorAll('.chrome-bar--bottom .v-btn')].find(b => b.textContent?.trim() === 'Save') as HTMLElement
        save.click()
        await flushPromises()
    }

    beforeEach(() => {
        resetApiMock()
        document.body.innerHTML = ''
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        apiMock.apiInventoryEntryRetrieve.mockImplementation(async ({id}: any) => lot(id, id === 7 ? 2 : 9))
    })

    it('Save in add mode creates a lot, reports the change and stays open for the next step', async () => {
        apiMock.apiInventoryEntryCreate.mockResolvedValue(lot(9, 1))
        const w = mountDialog(undefined as any, 'add')
        await flushPromises()

        await pressSave()

        expect(apiMock.apiInventoryEntryCreate).toHaveBeenCalledTimes(1)
        expect(apiMock.apiInventoryEntryPartialUpdate).not.toHaveBeenCalled()
        expect(w.emitted('update')).toHaveLength(1)
        expect(w.emitted('update:modelValue')).toBeUndefined()
        w.unmount()
    })

    it('Save in edit mode patches the lot, not creating one, reports the change and closes', async () => {
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue(lot(7, 5))
        const w = mountDialog(7)
        await flushPromises()
        ;(w.vm as any).amount = 5

        await pressSave()

        expect(apiMock.apiInventoryEntryPartialUpdate.mock.calls).toEqual([[{id: 7, patchedInventoryEntry: {amount: 5}}]])
        expect(apiMock.apiInventoryEntryCreate).not.toHaveBeenCalled()
        expect(w.emitted('update')).toHaveLength(1)
        expect(w.emitted('update:modelValue')).toEqual([[false]])
        w.unmount()
    })

    it('Save with nothing changed closes without reporting a change', async () => {
        const w = mountDialog(7)
        await flushPromises()

        await pressSave()

        expect(w.emitted('update:modelValue')).toEqual([[false]])
        expect(w.emitted('update')).toBeUndefined()
        expect(apiMock.apiInventoryEntryPartialUpdate).not.toHaveBeenCalled()
        w.unmount()
    })

    it('reads the lot it is given each time it is opened again', async () => {
        const w = mountDialog(7)
        await flushPromises()
        expect((w.vm as any).amount).toBe(2)
        await w.setProps({modelValue: false})
        await flushPromises()
        apiMock.apiInventoryEntryRetrieve.mockClear()

        await w.setProps({inventoryEntryId: 8})
        await w.setProps({modelValue: true})
        await flushPromises()

        expect(apiMock.apiInventoryEntryRetrieve.mock.calls).toEqual([[{id: 8}]])
        expect((w.vm as any).amount).toBe(9)
        w.unmount()
    })
})

describe('PantryBookingDialog - a save the server refuses, the unit alone, and the confirm buttons', () => {
    const lot = {id: 7, food: {id: 1, name: 'Flour'}, unit: {id: 1, name: 'g'}, amount: 2, inventoryLocation: {id: 1, name: 'Pantry', isFreezer: false}, expires: null, subLocation: ''}
    const footerButton = (name: string) => [...document.body.querySelectorAll('.chrome-bar--bottom .v-btn')].find(b => b.textContent?.trim() === name) as HTMLElement
    const press = async (name: string) => {
        footerButton(name).click()
        await flushPromises()
    }

    beforeEach(() => {
        resetApiMock()
        addErrorMock.mockClear()
        document.body.innerHTML = ''
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(lot)
    })

    it('a refused Add is reported and leaves the form open for another try', async () => {
        const failure = new Error('refused')
        apiMock.apiInventoryEntryCreate.mockRejectedValue(failure)
        const w = mountDialog(undefined as any, 'add')
        await flushPromises()

        await press('Save')

        expect(addErrorMock.mock.calls).toEqual([['CREATE_ERROR', failure]])
        expect(w.emitted('update:modelValue')).toBeUndefined()
        expect([footerButton('Save') !== undefined, footerButton('Copy')]).toEqual([true, undefined])
        await press('Save')
        expect(apiMock.apiInventoryEntryCreate).toHaveBeenCalledTimes(2)
        w.unmount()
    })

    it('a refused edit is reported and the dialog stays open with what was entered', async () => {
        const failure = new Error('refused')
        apiMock.apiInventoryEntryPartialUpdate.mockRejectedValue(failure)
        const w = mountDialog(7)
        await flushPromises()
        ;(w.vm as any).amount = 5

        await press('Save')

        expect(addErrorMock.mock.calls).toEqual([['UPDATE_ERROR', failure]])
        expect(w.emitted('update:modelValue')).toBeUndefined()
        expect((w.vm as any).amount).toBe(5)
        w.unmount()
    })

    it('a change of unit alone is saved as the unit alone', async () => {
        apiMock.apiInventoryEntryPartialUpdate.mockResolvedValue(lot)
        const w = mountDialog(7)
        await flushPromises()
        ;(w.vm as any).unit = {id: 2, name: 'kg'}

        await press('Save')

        expect(apiMock.apiInventoryEntryPartialUpdate.mock.calls).toEqual([[{id: 7, patchedInventoryEntry: {unit: {id: 2, name: 'kg'}}}]])
        w.unmount()
    })

    it('after an Add, Copy goes back to the booking form with the sub location that was added, and Close closes', async () => {
        apiMock.apiInventoryEntryCreate.mockResolvedValue({...lot, code: 'A1', subLocation: 'Top Shelf'})
        const w = mountDialog(undefined as any, 'add')
        await flushPromises()

        await press('Save')
        await press('Copy')

        expect([inputValue('SubLocation'), footerButton('Save') !== undefined]).toEqual(['Top Shelf', true])
        expect(w.emitted('update:modelValue')).toBeUndefined()

        await press('Save')
        await press('Close')
        expect(w.emitted('update:modelValue')).toEqual([[false]])
        w.unmount()
    })
})

describe('PantryBookingDialog - the lot cannot be fetched', () => {
    beforeEach(() => {
        resetApiMock()
        addErrorMock.mockClear()
        apiMock.apiInventoryEntryList.mockResolvedValue({results: []})
    })

    const lot = {id: 7, food: {id: 1, name: 'Peas'}, unit: null, amount: 3, inventoryLocation: {id: 1, name: 'Freezer'}, expires: undefined, subLocation: ''}

    it('reports it when the dialog is created open', async () => {
        const failure = new Error('gone')
        apiMock.apiInventoryEntryRetrieve.mockRejectedValue(failure)

        const w = mountDialog(7)
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([['FETCH_ERROR', failure]])
        w.unmount()
    })

    it('reports it when the dialog is opened again', async () => {
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(lot)
        const w = mountDialog(7)
        await flushPromises()
        await w.setProps({modelValue: false})
        const failure = new Error('gone')
        apiMock.apiInventoryEntryRetrieve.mockRejectedValue(failure)

        await w.setProps({modelValue: true})
        await flushPromises()

        expect(addErrorMock.mock.calls).toEqual([['FETCH_ERROR', failure]])
        w.unmount()
    })

    // regression coverage (not test-first)
    it('fills the form again when the dialog is opened again', async () => {
        apiMock.apiInventoryEntryRetrieve.mockResolvedValue(lot)
        const w = mountDialog(7)
        await flushPromises()
        await w.setProps({modelValue: false})
        expect((w.vm as any).food).toBeNull()

        await w.setProps({modelValue: true})
        await flushPromises()

        expect([(w.vm as any).food?.name, (w.vm as any).amount]).toEqual(['Peas', 3])
        w.unmount()
    })
})
