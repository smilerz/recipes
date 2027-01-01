/**
 * RequestState draws the body of a screen from a request: loading before the first answer, empty, the failure with a way to try again, or the
 * content. A list keeps its last answer under a failure, with a bar above it.
 */
import {describe, expect, it, vi} from 'vitest'
import {h, nextTick, reactive} from 'vue'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import RequestState from '@/components/common/RequestState.vue'

const en = {NotFound: 'Not found', err_fetching_resource: 'Error fetching', No_Results: 'No Results', Retry: 'Retry', Loading: 'Loading'}

function setup(request: {data?: unknown, state?: string, error?: unknown} = {}, props: Record<string, unknown> = {}) {
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en}})
    const req = reactive({data: undefined as unknown, state: 'idle', error: undefined as unknown, retry: vi.fn(), ...request})
    const wrapper = mount(RequestState, {
        props: {request: req, ...props} as any,
        slots: {default: () => h('div', {class: 'content'}, 'the rows')},
        global: {plugins: [i18n]},
    })
    const retryButton = () => wrapper.findAll('button').find(b => b.text() === 'Retry')
    const block = () => wrapper.findComponent({name: 'StateBlock'})
    return {wrapper, req, retryButton, block}
}

const failed = {state: 'error', error: {response: {status: 500}}}

describe('RequestState', () => {
    it.each(['idle', 'loading'])('says it is loading before the first answer (%s), never that there is nothing', state => {
        const {wrapper, block} = setup({state}, {empty: true})
        expect(block().props('state')).toBe('loading')
        expect(block().attributes('role')).toBe('status')
        expect(block().attributes('aria-label')).toBe('Loading')
        expect(wrapper.text()).not.toContain('No Results')
        expect(wrapper.find('.content').exists()).toBe(false)
        expect(wrapper.attributes('aria-busy')).toBe('true')
    })

    it('shows the content once it is there', () => {
        const {wrapper, block} = setup({state: 'ready', data: [1]})
        expect(wrapper.find('.content').exists()).toBe(true)
        expect(block().exists()).toBe(false)
        expect(wrapper.attributes('aria-busy')).toBe('false')
    })

    it('says there is nothing, in the words given or the usual ones', () => {
        const usual = setup({state: 'ready', data: []}, {empty: true})
        expect(usual.block().props('state')).toBe('empty')
        expect(usual.wrapper.text()).toContain('No Results')
        expect(usual.wrapper.find('.content').exists()).toBe(false)
        expect(setup({state: 'ready', data: []}, {empty: true, emptyMessage: 'No books'}).wrapper.text()).toContain('No books')
    })

    it('keeps the content while it loads again, and marks itself busy', () => {
        const {wrapper, block} = setup({state: 'loading', data: [1]})
        expect(wrapper.find('.content').exists()).toBe(true)
        expect(block().exists()).toBe(false)
        expect(wrapper.attributes('aria-busy')).toBe('true')
    })

    it('loads, not "no results", while asking again after an empty answer', () => {
        expect(setup({state: 'loading', data: []}, {empty: true}).block().props('state')).toBe('loading')
    })

    it('says the fetch failed, and tries again on Retry', async () => {
        const {wrapper, req, block, retryButton} = setup(failed)
        expect(block().props('state')).toBe('error')
        expect(block().attributes('role')).toBe('status')
        expect(wrapper.find('.content').exists()).toBe(false)
        await retryButton()!.trigger('click')
        expect(req.retry).toHaveBeenCalledTimes(1)
    })

    it('shows the failure, not "no results", when the answer kept from before was empty', () => {
        expect(setup({...failed, data: []}, {empty: true}).block().props('state')).toBe('error')
    })

    it('keeps the last answer under a failure, with a bar that tries again', async () => {
        const {wrapper, req, block, retryButton} = setup({...failed, data: [1]})
        expect(wrapper.find('.content').exists()).toBe(true)
        expect(block().exists()).toBe(false)
        const bar = wrapper.find('.request-state__bar')
        expect(bar.text()).toContain('Error fetching')
        expect(bar.attributes('role')).toBe('status')
        await retryButton()!.trigger('click')
        expect(req.retry).toHaveBeenCalledTimes(1)
    })

    it('says not found for a 404, with nothing to try again', () => {
        const {block, retryButton} = setup({state: 'error', error: {response: {status: 404}}})
        expect(block().props('state')).toBe('notfound')
        expect(retryButton()).toBeUndefined()
    })

    it('offers to try again, with no spinner, when cancelled before there was anything to show', async () => {
        const {wrapper, req, block, retryButton} = setup({state: 'idle', cancelled: true} as any)
        expect(block().props('state')).toBe('error')
        expect(wrapper.attributes('aria-busy')).toBe('false')
        await retryButton()!.trigger('click')
        expect(req.retry).toHaveBeenCalledTimes(1)
    })

    // a server table stays mounted whatever happens (it is what asks for its rows), so only the failure is drawn
    it.each(['idle', 'loading', 'ready'])('draws nothing but the content when it is the bar only (%s)', state => {
        const {wrapper, block} = setup({state}, {barOnly: true, empty: true})
        expect(block().exists()).toBe(false)
        expect(wrapper.find('.content').exists()).toBe(true)
        expect(wrapper.find('.request-state__bar').exists()).toBe(false)
    })

    it('says a failure in the bar, even with nothing to show, when it is the bar only', async () => {
        const {wrapper, req, block, retryButton} = setup(failed, {barOnly: true})
        expect(block().exists()).toBe(false)
        expect(wrapper.find('.request-state__bar').exists()).toBe(true)
        await retryButton()!.trigger('click')
        expect(req.retry).toHaveBeenCalledTimes(1)
    })

    it('draws the icon given for an empty list', () => {
        const {block} = setup({state: 'ready', data: []}, {empty: true, emptyIcon: '$books'})
        expect(block().props('icon')).toBe('$books')
    })

    it('follows the request as it changes', async () => {
        const {wrapper, req} = setup({state: 'loading'})
        expect(wrapper.find('.content').exists()).toBe(false)
        req.data = [1]
        req.state = 'ready'
        await nextTick()
        expect(wrapper.find('.content').exists()).toBe(true)
    })
})
