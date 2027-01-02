/**
 * A step that embeds a recipe uses a fraction of it (step_recipe_scale). The recipe page's Steps Overview already
 * showed that fraction; the embedded recipe under its step showed the full amounts, so one page gave two answers.
 */
import {describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {createI18n} from 'vue-i18n'
import {makeIngredient, makeStep} from '@/__tests__/factories'

vi.mock('@vueuse/core', async () => {
    const {ref} = await import('vue')
    return {useStorage: (_key: string, defaultValue: any) => ref(defaultValue)}
})
vi.mock('vue-router', () => ({useRouter: () => ({push: vi.fn()}), useRoute: () => ({query: {}})}))
vi.mock('@vueuse/router', async () => {
    const {ref} = await import('vue')
    return {useRouteQuery: () => ref(false)}  // a real ref, as in the app, so the store hands out the plain value
})

import StepView from '@/components/display/StepView.vue'
import NumberScalerDialog from '@/components/inputs/NumberScalerDialog.vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

/** the factor each ingredients table was given, in page order */
function factorsOf(step: any, ingredientFactor: number): string[] {
    const pinia = createPinia()
    setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
    const wrapper = mount(StepView, {
        props: {modelValue: step, ingredientFactor},
        global: {
            plugins: [pinia, i18n],
            stubs: {
                IngredientsTable: {props: ['modelValue', 'ingredientFactor'], template: '<div class="stub-table" :data-factor="ingredientFactor"/>'},
                Instructions: true,
                Timer: true,
            },
        },
    })
    const factors = wrapper.findAll('.stub-table').map(t => t.attributes('data-factor') as string)
    wrapper.unmount()
    return factors
}

const syrupStep = () => makeStep({id: 70, showIngredientsTable: true, ingredients: [makeIngredient({id: 71, amount: 200})]})
const embedding = (extra: Record<string, any> = {}) => makeStep({
    id: 7, ingredients: [], instruction: '', stepRecipe: 4398,
    stepRecipeData: {id: 4398, name: 'Simple Syrup', steps: [syrupStep()]} as any, ...extra,
})

describe('StepView with an embedded recipe', () => {
    it('scales the embedded recipe by the step\'s scale', () => {
        expect(factorsOf(embedding({stepRecipeScale: 0.5}), 1)).toEqual(['0.5'])
    })

    it('compounds the scale with the recipe\'s own factor', () => {
        expect(factorsOf(embedding({stepRecipeScale: 0.5}), 2)).toEqual(['1'])
    })

    it('leaves the embedded recipe as it was when the step has no scale', () => {
        expect(factorsOf(embedding({stepRecipeScale: undefined}), 2)).toEqual(['2'])
        expect(factorsOf(embedding({stepRecipeScale: 1}), 2)).toEqual(['2'])
    })

    it('does not scale the step\'s own ingredients by the embedded recipe\'s scale', () => {
        const step = embedding({
            stepRecipeScale: 0.5, instruction: 'Mix', showIngredientsTable: true,
            ingredients: [makeIngredient({id: 5, amount: 240})],
        })

        // the step's own table first, then the embedded recipe's
        expect(factorsOf(step, 2)).toEqual(['2', '1'])
    })
})

/** a step view whose parent keeps the step, as the recipe page does, so what it emits comes back in */
function mountEmbedding(extra: Record<string, any> = {}, ingredientFactor = 1) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {StepRecipeScaleHelp: 'The recipe itself uses {n}.'}}, missingWarn: false, fallbackWarn: false})
    const updates: any[] = []
    const wrapper = mount(StepView, {
        props: {
            modelValue: embedding(extra), ingredientFactor,
            'onUpdate:modelValue': (step: any) => { updates.push(step); wrapper.setProps({modelValue: step}) },
        },
        global: {
            plugins: [pinia, i18n],
            stubs: {
                IngredientsTable: {props: ['modelValue', 'ingredientFactor'], template: '<div class="stub-table" :data-factor="ingredientFactor"/>'},
                Instructions: true,
                Timer: true,
            },
        },
    })
    return {wrapper, updates}
}

describe('StepView: the embedded recipe\'s scale is a chip that opens a small dialog to change it while reading', () => {
    const chipText = (w: ReturnType<typeof mountEmbedding>['wrapper']) => w.find('[data-test="step-recipe-scale"]').text()
    const dialogOf = (w: ReturnType<typeof mountEmbedding>['wrapper']) => w.findComponent(NumberScalerDialog)

    it('shows the scale the step uses as a chip in the embedded recipe\'s header', () => {
        const {wrapper} = mountEmbedding({stepRecipeScale: 0.5})

        expect(wrapper.find('[data-test="step-recipe-scale"]').classes()).toContain('v-chip')
        expect(wrapper.find('[data-test="step-recipe-scale"]').classes()).toContain('rounded-sm')  // squarer than the default pill
        expect(chipText(wrapper)).toContain('Scale: 0.5')
        const header = wrapper.findAll('.v-card-title').find(t => t.find('[data-test="step-recipe-scale"]').exists() && t.text().includes('Simple Syrup'))
        expect(header).toBeTruthy()
    })

    it('shows 1 when the step has no scale', () => {
        expect(chipText(mountEmbedding({stepRecipeScale: undefined}).wrapper)).toContain('1')
    })

    it('opens a dialog on the chip that starts from the current scale and says what it does', () => {
        const {wrapper} = mountEmbedding({stepRecipeScale: 0.5})

        expect(dialogOf(wrapper).props('number')).toBe(0.5)
        expect(dialogOf(wrapper).props('text')).toContain('0.5')  // what the recipe itself says, so it can be put back
    })

    it('confirming a scale rescales the embedded amounts and tells the parent', async () => {
        const {wrapper, updates} = mountEmbedding({stepRecipeScale: 0.5})

        dialogOf(wrapper).vm.$emit('confirm', 0.75)
        await wrapper.vm.$nextTick()

        expect(updates.at(-1).stepRecipeScale).toBe(0.75)
        expect(chipText(wrapper)).toContain('0.75')
        // it keeps the default colour: a changed scale is not a warning
        expect(wrapper.find('[data-test="step-recipe-scale"]').classes().filter(c => /^(text|bg)-(cancel|warning|success|create)/.test(c))).toEqual([])
        expect(wrapper.findAll('.stub-table').map(t => t.attributes('data-factor'))).toEqual(['0.75'])
    })

    it('ignores a scale of zero or less, which would make the recipe vanish', async () => {
        const {wrapper, updates} = mountEmbedding({stepRecipeScale: 0.5})

        dialogOf(wrapper).vm.$emit('confirm', 0)
        await wrapper.vm.$nextTick()

        expect(updates).toHaveLength(0)
        expect(chipText(wrapper)).toContain('0.5')
    })

    it('changes only the copy on the page: the step\'s own ingredients keep the recipe factor', async () => {
        const {wrapper} = mountEmbedding({stepRecipeScale: 0.5, instruction: 'Mix', showIngredientsTable: true, ingredients: [makeIngredient({id: 5, amount: 1})]}, 2)

        dialogOf(wrapper).vm.$emit('confirm', 0.75)
        await wrapper.vm.$nextTick()

        // the step's own table first (still 2), then the embedded recipe's (2 x 0.75)
        expect(wrapper.findAll('.stub-table').map(t => t.attributes('data-factor'))).toEqual(['2', '1.5'])
    })
})

describe('StepView: how the instructions of a step without an ingredients table are laid out', () => {
    function mountStep(step: any, {setting, print = false}: {setting?: 'full' | 'right', print?: boolean} = {}) {
        const pinia = createPinia()
        setActivePinia(pinia)
        const store = useUserPreferenceStore()
        if (setting) store.deviceSettings.recipe_stepNoIngredientsLayout = setting
        store.isPrintMode = print
        const i18n = createI18n({legacy: false, locale: 'en', messages: {en: {}}, missingWarn: false, fallbackWarn: false})
        return mount(StepView, {
            props: {modelValue: step, ingredientFactor: 1},
            global: {plugins: [pinia, i18n], stubs: {IngredientsTable: true, Instructions: true, Timer: true}},
        })
    }

    /** the grid classes of the instructions column: its width and offset */
    const instructionColumn = (w: ReturnType<typeof mountStep>) =>
        w.get('.markdown-body').classes().filter(c => c.startsWith('v-col--')).sort()

    const textOnly = () => makeStep({id: 1, instruction: 'Rest', ingredients: [], showIngredientsTable: true})
    const hiddenTable = () => makeStep({id: 2, instruction: 'Rest', ingredients: [makeIngredient({id: 3})], showIngredientsTable: false})
    const withTable = () => makeStep({id: 4, instruction: 'Mix', ingredients: [makeIngredient({id: 5})], showIngredientsTable: true})

    const FULL = ['v-col--cols-12', 'v-col--cols-md-12']
    const HALF = ['v-col--cols-12', 'v-col--cols-md-6']

    it('uses the full width by default', () => {
        expect(instructionColumn(mountStep(textOnly()))).toEqual(FULL)
    })

    it('uses the full width when the step\'s ingredients table is hidden', () => {
        expect(instructionColumn(mountStep(hiddenTable()))).toEqual(FULL)
    })

    it('stands in the right half, where it is beside an ingredients table, when set to right aligned', () => {
        expect(instructionColumn(mountStep(textOnly(), {setting: 'right'}))).toEqual([...HALF, 'v-col--offset-md-6'])
    })

    it.each(['full', 'right'] as const)('leaves a step with an ingredients table alone when set to %s', (setting) => {
        expect(instructionColumn(mountStep(withTable(), {setting}))).toEqual(HALF)
    })

    it.each(['full', 'right'] as const)('leaves the print layout alone when set to %s', (setting) => {
        expect(instructionColumn(mountStep(textOnly(), {setting, print: true}))).toEqual(['v-col--cols-6', 'v-col--cols-md-6'])
    })
})

describe('StepView: pressing the scale chip', () => {
    it('opens the dialog, with the scale in use in its field and the recipe\'s own scale in its text', async () => {
        document.body.innerHTML = ''
        const {wrapper} = mountEmbedding({stepRecipeScale: 0.5})
        const dialog = () => document.body.querySelector('.v-overlay--active') as HTMLElement
        wrapper.findComponent(NumberScalerDialog).vm.$emit('confirm', 0.75)
        await flushPromises()
        expect(dialog()).toBeNull()

        await wrapper.get('[data-test="step-recipe-scale"]').trigger('click')
        await flushPromises()

        expect(dialog().textContent).toContain('The recipe itself uses 0.5.')
        expect([...dialog().querySelectorAll('input')].map(i => i.value)).toContain('0.75')
        wrapper.unmount()
    })
})
