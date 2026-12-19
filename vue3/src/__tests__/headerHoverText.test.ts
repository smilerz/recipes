/**
 * An icon-only control says what it does on hover, as it does to a screen reader: every icon-only button in the bars of a page (head, toolbar,
 * select bar, paging bar) has a title, and so does a tab of the shopping list, whose labels are hidden on a phone.
 */
import {describe, expect, it} from 'vitest'
import {readFileSync, readdirSync} from 'node:fs'
import {join} from 'node:path'

const SRC = join(__dirname, '..')
const bars = [
    ...readdirSync(join(SRC, 'components/common')).filter(f => f.endsWith('.vue')).map(f => `components/common/${f}`),
    'components/model_list/ListToolbar.vue',
    'components/display/ShoppingUndoButton.vue',
    'components/display/ShoppingListView.vue',
    'components/display/PantryFilterBar.vue',
    'components/display/TabSwitchMenu.vue',
    'pages/PantryPage.vue',
    'pages/ModelListPage.vue',
]

// the attributes of a tag, which may hold a > inside a quoted expression (:disabled="page >= totalPages")
function tagsOf(source: string, tag: string) {
    return [...source.matchAll(new RegExp(`<${tag}\\b((?:"[^"]*"|'[^']*'|[^>"'])*)>`, 'gs'))].map(m => {
        const end = source.indexOf(`</${tag}>`, m.index)
        return {attrs: m[1], line: source.slice(0, m.index).split('\n').length, body: end < 0 ? '' : source.slice(m.index, end)}
    })
}

describe('hover text on the bars', () => {
    it('has a title on every icon-only button', () => {
        const missing: string[] = []
        for (const file of bars) {
            const source = readFileSync(join(SRC, file), 'utf8')
            for (const {attrs, line, body} of tagsOf(source, 'v-btn')) {
                // (a button with a tooltip of its own says it on hover already)
                if (/(^|\s):?icon\b/.test(attrs) && !/(^|\s):?title\b/.test(attrs) && !body.includes('<v-tooltip')) missing.push(`${file}:${line}`)
            }
        }
        expect(missing).toEqual([])
    })

    it('has a title on every tab of the shopping list', () => {
        const source = readFileSync(join(SRC, 'components/display/ShoppingListView.vue'), 'utf8')
        const missing = tagsOf(source, 'v-tab').filter(t => !/(^|\s):?title\b/.test(t.attrs)).map(t => t.line)
        expect(missing).toEqual([])
    })
})
