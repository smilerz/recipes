/**
 * The warning on a dish whose sub-recipe nobody has planned: a button that says what is missing when it is pressed,
 * since a phone has no hover. It is used inside rows that open something when tapped, so pressing it must not reach the row.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {defineComponent, h} from 'vue'
import PrepGapWarning from '@/components/display/PrepGapWarning.vue'

describe('PrepGapWarning', () => {
    let wrapper: ReturnType<typeof mount> | undefined
    afterEach(() => wrapper?.unmount())

    function mountWarning(names: string[], onRowClick = vi.fn(), missing: string[] = []) {
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {PrepNotPlanned: 'Not planned: {names}', MissingFoods: 'Missing: {names}'}}, missingWarn: false, fallbackWarn: false})
        // a row that opens something when tapped, with the warning inside it
        const Row = defineComponent({render: () => h('div', {class: 'row', onClick: onRowClick}, [h(PrepGapWarning, {names, missing})])})
        wrapper = mount(Row, {
            global: {
                plugins: [i18n],
                // the menu's content is teleported and only rendered while open; render it in place so its text can be read
                stubs: {VMenu: {template: '<div class="menu-stub"><slot /></div>'}},
            },
        })
        return {wrapper, onRowClick}
    }

    it('is a button named by what is not planned', () => {
        const {wrapper} = mountWarning(['Simple syrup', 'Lime cordial'])
        const button = wrapper.find('button')

        expect(button.exists()).toBe(true)
        expect(button.attributes('aria-label')).toBe('Not planned: Simple syrup, Lime cordial')
    })

    it('says what is not planned in its popup, as "Not planned: ..."', () => {
        const {wrapper} = mountWarning(['Simple syrup', 'Lime cordial'])

        expect(wrapper.find('.menu-stub').text()).toBe('Not planned: Simple syrup, Lime cordial')
    })

    it('says what food is missing when that is all there is', () => {
        const {wrapper} = mountWarning([], vi.fn(), ['Anchovy', 'Zucchini'])

        expect(wrapper.find('button').attributes('aria-label')).toBe('Missing: Anchovy, Zucchini')
        expect(wrapper.find('.menu-stub').text()).toBe('Missing: Anchovy, Zucchini')
    })

    it('says both, on a line each, when a sub-recipe is not planned and food is missing', () => {
        const {wrapper} = mountWarning(['Simple syrup'], vi.fn(), ['Anchovy'])

        expect(wrapper.findAll('[data-test="prep-gap-line"]').map(line => line.text())).toEqual(['Not planned: Simple syrup', 'Missing: Anchovy'])
        expect(wrapper.find('button').attributes('aria-label')).toBe('Not planned: Simple syrup. Missing: Anchovy')
    })

    it('does not reach the row around it when pressed', async () => {
        const {wrapper, onRowClick} = mountWarning(['Simple syrup'])

        await wrapper.find('button').trigger('click')

        expect(onRowClick).not.toHaveBeenCalled()
    })
})
