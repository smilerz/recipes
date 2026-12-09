/**
 * The shells are the rule, a different structure is the exception that has to be written down.
 *
 *  - every page has the shared head (PageHeader), or delegates it to a component that has it (or a shell piece of its own), or is listed here
 *    with the reason it has none;
 *  - every dialog is a DialogShell (or a BatchActionDialog, which is one), and every bottom sheet is a DialogShell sheet, unless it is listed here
 *    with the reason it is not.
 *
 * A new page or dialog that does not follow fails this test and says so; the lists cannot rot either: an entry that no longer does what it is
 * excused for, or names a file that is gone, fails too, so an exception that is no longer needed is removed. Decided 2026-12-09.
 */
import {describe, expect, it} from 'vitest'

// the source of every component, as text
const sources: Record<string, string> = {
    ...import.meta.glob('../pages/*.vue', {query: '?raw', import: 'default', eager: true}) as Record<string, string>,
    ...import.meta.glob('../components/**/*.vue', {query: '?raw', import: 'default', eager: true}) as Record<string, string>,
    ...import.meta.glob('../apps/**/*.vue', {query: '?raw', import: 'default', eager: true}) as Record<string, string>,
}
const source = (path: string): string => {
    const key = Object.keys(sources).find(k => k.endsWith('/' + path))
    expect(key, `${path} does not exist: remove it from the list`).toBeDefined()
    return sources[key!]
}
const pages = Object.keys(sources).filter(k => k.startsWith('../pages/'))

/** what a component renders: the text between its first <template> and its last </template>, wherever its <script> is */
const template = (text: string): string => {
    const start = text.indexOf('<template>')
    const end = text.lastIndexOf('</template>')
    return start >= 0 && end > start ? text.slice(start, end) : ''
}
/** whether a template uses a component as a tag (kebab or Pascal case), not just mentions its name in a comment or an unused import */
const usesTag = (text: string, name: string): boolean => {
    const kebab = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
    return new RegExp(`<(${name}|${kebab})[\\s>/]`).test(template(text))
}

/** pages without a PageHeader of their own: the page it is delegated to, or nothing, with the reason */
const PAGE_EXCEPTIONS: Record<string, {delegatesTo?: {file: string, uses: string}, reason: string}> = {
    '404Page.vue': {reason: 'an error state: no head and no actions at the top'},
    'StartPage.vue': {reason: 'the home page: no head and no actions at the top'},
    'TestPage.vue': {reason: 'a developer page, not part of the app'},
    'ShoppingListPage.vue': {delegatesTo: {file: 'components/display/ShoppingListView.vue', uses: 'PageHeader'}, reason: 'the page is the shopping view, which has the head (the embedded meal plan list is the other user of the view)'},
    'MealPlanPage.vue': {delegatesTo: {file: 'components/display/MealPlanAgendaList.vue', uses: 'ScrollChromeBar'}, reason: 'a calendar that fills the page (its header is inside it, always in view); the phone list has its toolbar as a scroll bar'},
    'RecipeViewPage.vue': {delegatesTo: {file: 'components/display/RecipeView.vue', uses: 'RecipeQuickActionBar'}, reason: 'a hero image and its own action row; the phone gets the action bar once that row has scrolled away'},
}

/** files with a raw v-dialog, with the reason it is not a DialogShell */
const DIALOG_EXCEPTIONS: Record<string, string> = {
    'components/dialogs/ModelEditDialog.vue': 'it only hosts a model editor, and ModelEditorBase draws the header and footer with the same scroll bars',
    'components/inputs/StepEditor.vue': 'the full-screen markdown editor of a step\'s instructions (its other dialogs and its sheet are shells)',
    'components/dialogs/ActionConfirmDialog.vue': 'the one shared confirmation: a small card, not a form',
    'components/display/ImageLightbox.vue': 'a full-screen image viewer, no header or footer',
}

/** files with a raw v-bottom-sheet, with the reason it is not a DialogShell sheet */
const SHEET_EXCEPTIONS: Record<string, string> = {
    'components/common/TabbedDrawer.vue': 'a drag-to-dismiss handle and tabs are the frame of the sheet, not content that scrolls under it',
    'apps/tandoor/Tandoor.vue': 'the phone\'s menu: a list of links, not a form with a header and footer',
}

describe('every page has the shared head or says why not', () => {
    it.each(pages.map(p => p.split('/').pop()!))('%s', page => {
        const text = source('pages/' + page)
        if (!(page in PAGE_EXCEPTIONS)) {
            expect(usesTag(text, 'PageHeader'), `${page} does not render a PageHeader: use it, or list the page in PAGE_EXCEPTIONS with the reason`).toBe(true)
            return
        }
        expect(usesTag(text, 'PageHeader'), `${page} has a PageHeader now: remove it from PAGE_EXCEPTIONS`).toBe(false)
        expect(PAGE_EXCEPTIONS[page].reason.length, `${page} is excused without a reason`).toBeGreaterThan(15)
        const delegate = PAGE_EXCEPTIONS[page].delegatesTo
        if (delegate) {
            expect(usesTag(source(delegate.file), delegate.uses), `${delegate.file} no longer renders ${delegate.uses}, which ${page} relies on`).toBe(true)
        }
    })
})

describe('every dialog is a shell, and every sheet a shell sheet, or says why not', () => {
    const usesRaw = (tag: string) => Object.entries(sources).filter(([key, text]) => !key.endsWith('/DialogShell.vue') && template(text).includes(tag))
    const relative = (key: string) => key.replace(/^\.\.\//, '')

    it('has no raw v-dialog outside the listed files', () => {
        const unlisted = usesRaw('<v-dialog').map(([key]) => relative(key)).filter(path => !(path in DIALOG_EXCEPTIONS))
        expect(unlisted, `use DialogShell (or BatchActionDialog) instead of a raw v-dialog, or list the file in DIALOG_EXCEPTIONS with the reason`).toEqual([])
    })

    it('has no raw v-bottom-sheet outside the listed files', () => {
        const unlisted = usesRaw('<v-bottom-sheet').map(([key]) => relative(key)).filter(path => !(path in SHEET_EXCEPTIONS))
        expect(unlisted, `use a DialogShell sheet instead of a raw v-bottom-sheet, or list the file in SHEET_EXCEPTIONS with the reason`).toEqual([])
    })

    it.each(Object.keys(DIALOG_EXCEPTIONS))('%s still has the raw v-dialog it is excused for', path => {
        expect(template(source(path)), `${path} has no raw v-dialog any more: remove it from DIALOG_EXCEPTIONS`).toContain('<v-dialog')
        expect(DIALOG_EXCEPTIONS[path].length, `${path} is excused without a reason`).toBeGreaterThan(15)
    })

    it.each(Object.keys(SHEET_EXCEPTIONS))('%s still has the raw v-bottom-sheet it is excused for', path => {
        expect(template(source(path)), `${path} has no raw v-bottom-sheet any more: remove it from SHEET_EXCEPTIONS`).toContain('<v-bottom-sheet')
        expect(SHEET_EXCEPTIONS[path].length, `${path} is excused without a reason`).toBeGreaterThan(15)
    })
})
