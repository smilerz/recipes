/**
 * The dropdown on a tab that chooses what the tab is about (which supermarket, which shopping lists). The tab itself opens the
 * editor of what is chosen; the arrow opens this menu.
 */
import {describe, expect, it} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createI18n} from 'vue-i18n'
import {VListItem} from 'vuetify/components'
import TabSwitchMenu from '@/components/display/TabSwitchMenu.vue'

const items = [{id: 3, name: 'Marianos'}, {id: 4, name: 'Jewel'}]

async function openMenu(props: Record<string, any>) {
    const w = mount({
        components: {TabSwitchMenu},
        props: ['menuProps'],
        template: '<button class="tab"><span>x</span><tab-switch-menu v-bind="menuProps" @select="$emit(\'select\', $event)"/></button>',
        emits: ['select'],
    }, {
        props: {menuProps: {items, selectedIds: [], clearLabel: 'All', modelValue: true, ...props}},
        attachTo: document.body,
        global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})]},
    })
    await flushPromises()
    return w
}

describe('TabSwitchMenu', () => {
    it('lists the choices, with the chosen one active, and picks one', async () => {
        const w = await openMenu({selectedIds: [3]})
        const list = w.findAllComponents(VListItem)

        expect(list[0].text()).toBe('All')
        const marianos = list.find(i => i.text().includes('Marianos'))!
        expect(marianos.props('active')).toBe(true)

        await list.find(i => i.text().includes('Jewel'))!.trigger('click')
        expect(w.emitted('select')![0]).toEqual([[4]])
        w.unmount()
    })

    it('picks none with the first item', async () => {
        const w = await openMenu({selectedIds: [3]})

        await w.findAllComponents(VListItem)[0].trigger('click')

        expect(w.emitted('select')![0]).toEqual([[]])
        w.unmount()
    })

    // "no list" is a choice of its own (the entries on no list), next to All, which is no choice at all
    it('has a None row to choose among the others when it is given an id, which is not the same as All', async () => {
        const w = await openMenu({selectedIds: [3], multiple: true, noneId: -1})

        expect(w.findAllComponents(VListItem).map(i => i.text())).toEqual(['All', 'None', 'Marianos', 'Jewel'])

        await w.findAllComponents(VListItem)[1].trigger('click')
        expect(w.emitted('select')![0]).toEqual([[3, -1]])
        w.unmount()
    })

    it('adds and removes lists one by one when several can be chosen', async () => {
        const w = await openMenu({selectedIds: [3], multiple: true})
        const jewel = () => w.findAllComponents(VListItem).find(i => i.text().includes('Jewel'))!
        const marianos = () => w.findAllComponents(VListItem).find(i => i.text().includes('Marianos'))!

        await jewel().trigger('click')
        await marianos().trigger('click')

        expect(w.emitted('select')).toEqual([[[3, 4]], [[]]])
        w.unmount()
    })
})

// (the helper above holds the menu open; these open it from the tab and leave it to itself)
describe('TabSwitchMenu single choice', () => {
    async function openFromTab(props: Record<string, any>) {
        const w = mount({
            components: {TabSwitchMenu},
            setup: () => ({bound: {items, clearLabel: 'All', ...props}}),
            template: '<button class="tab"><span>x</span><tab-switch-menu v-bind="bound" @select="$emit(\'select\', $event)"/></button>',
            emits: ['select'],
        }, {attachTo: document.body, global: {plugins: [createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})]}})
        await flushPromises()
        await w.find('button.tab').trigger('click')
        await flushPromises()
        return w
    }
    const row = (w: Awaited<ReturnType<typeof openFromTab>>, name: string) => w.findAllComponents(VListItem).find(i => i.text() === name)!
    const isOpen = () => document.body.querySelector('.v-overlay--active') !== null

    it('keeps the chosen one chosen when it is picked again, and closes', async () => {
        const w = await openFromTab({selectedIds: [3]})
        expect(isOpen()).toBe(true)

        await row(w, 'Marianos').trigger('click')
        await flushPromises()

        expect(w.emitted('select')).toEqual([[[3]]])
        expect(isOpen()).toBe(false)
        w.unmount()
    })

    it('stays open while several can be chosen', async () => {
        const w = await openFromTab({selectedIds: [3], multiple: true})

        await row(w, 'Jewel').trigger('click')
        await flushPromises()

        expect(isOpen()).toBe(true)
        w.unmount()
    })
})
