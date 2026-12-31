/**
 * Under a link that carries its own token (the calendar feed, the bookmarklet): when the token was made and when it ends, and one
 * action, "Rotate token", which asks how long the old link should keep working before it asks the parent to replace it.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {defineComponent, h, ref} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import LinkTokenDetails from '@/components/display/LinkTokenDetails.vue'

const messages = {
    LinkCreated: 'Created {date}', ExpiresOn: 'Expires {date}', RotateToken: 'Rotate token', RotateTokenMessage: 'Message',
    ReplaceTokenNow: 'Replace now', KeepOldTokenOneDay: 'Keep 1 day', KeepOldTokenDays: 'Keep {days} days',
}

/** stands in for ActionConfirmDialog: answers `answer`, having let the test choose a value in its select first */
function confirmStub(answer: boolean, choose?: number) {
    const calls = {open: vi.fn(), setSelectOptions: vi.fn()}
    const stub = defineComponent({
        setup(_, {expose}) {
            const selectedValue = ref<number | null>(null)
            expose({
                selectedValue,
                open: (opts: any) => { calls.open(opts); return new Promise(resolve => setTimeout(() => { if (choose !== undefined) selectedValue.value = choose; resolve(answer) })) },
                setSelectOptions: (opts: any) => { calls.setSelectOptions(opts); selectedValue.value = null },
            })
            return () => h('div')
        },
    })
    return {stub, calls}
}

function mountDetails(answer = true, choose?: number, props: Record<string, any> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: messages}, missingWarn: false, fallbackWarn: false})
    const {stub, calls} = confirmStub(answer, choose)
    const wrapper = mount(LinkTokenDetails, {
        props: {created: new Date('2026-05-01T12:00:00Z'), expires: new Date('2031-05-01T12:00:00Z'), ...props},
        global: {plugins: [i18n], stubs: {ActionConfirmDialog: stub}},
    })
    return {wrapper, calls}
}

describe('LinkTokenDetails', () => {
    afterEach(() => vi.useRealTimers())

    it('shows when the token was created and when it expires', () => {
        const {wrapper} = mountDetails()

        expect(wrapper.find('[data-test="link-created"]').text()).toMatch(/^Created .*2026/)
        expect(wrapper.find('[data-test="link-expires"]').text()).toMatch(/^Expires .*2031/)
    })

    it('shows neither before the token has loaded', () => {
        const {wrapper} = mountDetails(true, undefined, {created: undefined, expires: undefined})

        expect(wrapper.find('[data-test="link-created"]').exists()).toBe(false)
        expect(wrapper.find('[data-test="link-expires"]').exists()).toBe(false)
    })

    it('offers replacing now, or keeping the old link for 1, 3 or 7 days, with 7 chosen', async () => {
        const {wrapper, calls} = mountDetails()

        await wrapper.find('[data-test="link-new"]').trigger('click')
        await vi.waitFor(() => expect(calls.setSelectOptions).toHaveBeenCalled())

        expect(calls.setSelectOptions.mock.calls[0][0]).toEqual([
            {value: 0, label: 'Replace now'}, {value: 1, label: 'Keep 1 day'}, {value: 3, label: 'Keep 3 days'}, {value: 7, label: 'Keep 7 days'},
        ])
        expect(calls.open.mock.calls).toEqual([[{
            title: 'Rotate token', icon: 'fa-solid fa-arrows-rotate', message: 'Message', confirmLabel: 'Rotate token', confirmColor: 'info',
        }]])
    })

    it('asks the parent to replace it, keeping the old link for the chosen days', async () => {
        const {wrapper} = mountDetails(true, 3)

        await wrapper.find('[data-test="link-new"]').trigger('click')
        await vi.waitFor(() => expect(wrapper.emitted('rotate')).toBeTruthy())

        expect(wrapper.emitted('rotate')).toEqual([[3]])
    })

    it('keeps the old link for 7 days unless another choice is made', async () => {
        const {wrapper} = mountDetails(true)

        await wrapper.find('[data-test="link-new"]').trigger('click')
        await vi.waitFor(() => expect(wrapper.emitted('rotate')).toBeTruthy())

        expect(wrapper.emitted('rotate')).toEqual([[7]])
    })

    it('replaces it at once when that is chosen', async () => {
        const {wrapper} = mountDetails(true, 0)

        await wrapper.find('[data-test="link-new"]').trigger('click')
        await vi.waitFor(() => expect(wrapper.emitted('rotate')).toBeTruthy())

        expect(wrapper.emitted('rotate')).toEqual([[0]])
    })

    it('does nothing when the replacement is not confirmed', async () => {
        vi.useFakeTimers()
        const {wrapper, calls} = mountDetails(false)

        await wrapper.find('[data-test="link-new"]').trigger('click')
        await vi.waitFor(() => expect(calls.open).toHaveBeenCalled())
        // the stub answers from a timer: run it and everything that follows the answer
        await vi.runAllTimersAsync()

        expect(wrapper.emitted('rotate')).toBeUndefined()
    })

    it('cannot be pressed before there is a token to replace', () => {
        const {wrapper} = mountDetails(true, undefined, {created: undefined, expires: undefined})

        expect(wrapper.find('[data-test="link-new"]').attributes('disabled')).toBeDefined()
    })

    it('cannot be pressed while the token is loading', () => {
        const {wrapper} = mountDetails(true, undefined, {loading: true})

        expect(wrapper.find('[data-test="link-new"]').attributes('disabled')).toBeDefined()
    })
})
