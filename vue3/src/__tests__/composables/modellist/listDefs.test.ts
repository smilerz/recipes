/**
 * What the list definitions of the models point at has to exist: the pages they navigate to get the row's own id,
 * the labels are real texts, and the default columns and quick actions are ones the model has.
 */
import {describe, it, expect} from 'vitest'
import en from '@/locales/en.json'
import {CustomFilterTypeEnum} from '@/openapi'
import {TAutomation, TCookLog, TCustomFilter, TFood, TKeyword, TUnit, TUserFile, TViewLog, type Model} from '@/types/Models'
import {RECIPE_FILTER_DEFS} from '@/composables/modellist/RecipeList'

const MODELS: Model[] = [TAutomation, TCookLog, TCustomFilter, TFood, TKeyword, TUnit, TUserFile, TViewLog]

describe.each(MODELS.map(m => [m.name, m] as const))('%s list definitions', (name, model) => {
    const item = {id: 7, name: 'x', recipe: {id: 30}} as any

    it('labels every filter, action and sort with an existing text', () => {
        const defs: any[] = [...(model.filterDefs ?? []), ...(model.actionDefs ?? []), ...(model.sortDefs ?? [])]
        const keys = defs.flatMap(d => [d.labelKey, d.suffixKey, ...(d.options ?? []).map((o: any) => o.labelKey)]).filter(k => !!k)
        expect(keys.filter(k => !(k in en))).toEqual([])
    })

    it('gives every filter that picks a record its model, and every toggle the field it flips', () => {
        expect((model.filterDefs ?? []).filter(d => d.type === 'model-select' && !d.modelName).map(d => d.key)).toEqual([])
        expect((model.actionDefs ?? []).filter(a => a.isToggle && !a.toggleField).map(a => a.key)).toEqual([])
    })

    it('edits, moves and deletes the row the action was used on', () => {
        for (const action of model.actionDefs ?? []) {
            if (action.routeName === 'ModelEditPage' || action.routeName === 'ModelDeletePage') {
                expect(action.routeParams!(item, name), action.key).toEqual({model: name, id: 7})
            }
        }
    })

    it('defaults only to columns and quick actions the model has', () => {
        const defaults = model.listSettings?.defaults
        const columns = model.tableHeaders.map(h => h.key)
        const actions = (model.actionDefs ?? []).map(a => a.key)
        expect((defaults?.mobileSubtitle ?? []).filter(k => !columns.includes(k))).toEqual([])
        expect((defaults?.quickActions ?? []).filter(k => !actions.includes(k))).toEqual([])
    })
})

describe('list definitions of single models', () => {
    // settingsKey names what is stored on the device for a list: changing one loses what the user had chosen there
    it('stores each list under its own name, with the panels it has', () => {
        const switches = (model: Model) => {
            const {defaults, settingsKey, settingsPanel, mobileList, statsFooter, treeEnabled} = model.listSettings!
            const on = Object.entries({settingsPanel, mobileList, statsFooter, treeEnabled, showStats: defaults?.showStats}).filter(([, value]) => value).map(([key]) => key)
            return [settingsKey, on.join(' ')]
        }

        expect(MODELS.map(switches)).toEqual([
            ['automation', 'settingsPanel mobileList statsFooter showStats'],
            ['cookLog', 'settingsPanel mobileList'],
            ['customFilter', 'settingsPanel mobileList'],
            ['food', 'settingsPanel mobileList statsFooter treeEnabled showStats'],
            ['keyword', 'settingsPanel mobileList statsFooter treeEnabled showStats'],
            ['unit', 'settingsPanel mobileList statsFooter showStats'],
            ['userFile', 'settingsPanel mobileList'],
            ['viewLog', 'settingsPanel mobileList'],
        ])
    })

    it('sorts the logs, saved searches and files by their fields, newest or largest first', () => {
        const sorts = (model: Model) => (model.sortDefs ?? []).map(s => s.defaultDescending ? `-${s.key}` : s.key)

        expect(sorts(TCookLog)).toEqual(['-created_at', '-rating', 'recipe__name'])
        expect(sorts(TViewLog)).toEqual(['-created_at', 'recipe__name'])
        expect(sorts(TCustomFilter)).toEqual(['name', 'type', '-created_at'])
        expect(sorts(TUserFile)).toEqual(['name', '-file_size_kb', '-created_at'])
    })

    // the automation list request takes no `disabled`: that filter does nothing, the open defect noted in AutomationList.test.ts
    it('gives automations, cook logs and saved searches these filters', () => {
        const filters = (model: Model) => (model.filterDefs ?? []).map(d => [d.key, d.type, d.modelName])

        expect(filters(TAutomation)).toEqual([['type', 'select', undefined], ['disabled', 'tristate', undefined]])
        expect(filters(TCookLog)).toEqual([['recipe', 'model-select', 'Recipe']])
        expect(filters(TCustomFilter)).toEqual([['type', 'select', undefined]])
    })

    it('lets a food be toggled for shopping, ignored and in the pantry', () => {
        expect((TFood.actionDefs ?? []).filter(a => a.isToggle).map(a => a.key)).toEqual(['shopping', 'ignore', 'pantry'])
    })

    const actions = (model: Model) => (model.actionDefs ?? []).map(a => [a.key, a.routeName, a.routeQuery?.({id: 7} as any)])

    it('gives each model its own actions', () => {
        const edit = ['edit', 'ModelEditPage', undefined]
        const remove = ['delete', 'ModelDeletePage', undefined]
        expect(actions(TAutomation)).toEqual([['toggle-disabled', undefined, undefined], edit, remove])
        expect(actions(TCookLog)).toEqual([edit, remove])
        expect(actions(TUserFile)).toEqual([edit, remove])
        expect(actions(TCustomFilter)).toEqual([['edit', 'SearchPage', {editFilter: 7}], remove])
        expect(actions(TKeyword)).toEqual([edit, ['merge', undefined, undefined], ['move', 'ModelEditPage', {tab: 'hierarchy'}], remove])
        expect(actions(TUnit)).toEqual([edit, ['ingredient-editor', 'IngredientEditorPage', {unit_id: 7}], ['merge', undefined, undefined], remove])
        expect(actions(TViewLog)).toEqual([])
    })

    it('offers the saved search types the backend knows', () => {
        const type = TCustomFilter.filterDefs!.find(d => d.key === 'type')!
        expect(type.options!.map(o => o.value).sort()).toEqual(Object.values(CustomFilterTypeEnum).sort())
    })

    it('has a hidden filter of the same model behind every key of a recipe tag group', () => {
        for (const group of RECIPE_FILTER_DEFS.filter(d => d.type === 'tag-group')) {
            const variants = group.variantKeys!.map(key => RECIPE_FILTER_DEFS.find(d => d.key === key))
            expect(variants.map(d => [d?.type, d?.modelName, d?.hidden]), group.key)
                .toEqual(Array(4).fill(['tag-select', group.modelName, true]))
        }
    })
})
