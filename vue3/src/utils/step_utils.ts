import {MessageType, useMessageStore} from "@/stores/MessageStore";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import {SourceImportStep, Step} from "@/openapi";

interface StepLike {
    instruction?: string;
    ingredients?: Array<any>;
    showIngredientsTable?: boolean;
}

/**
 * Steps and ingredients are read back by order, then by id, so after moving them around the order must be their place in the list.
 * Returns numbered copies. A list in which nothing has an order is all new and is saved in the order it is sent: left as it is.
 */
function inListOrder<T>(items: T[]): T[] {
    if (!items.some(item => (item as {order?: number | null}).order != null)) return items
    return items.map((item, order) => ({...item, order}))
}

/**
 * utility function used by splitAllSteps and splitStep to split a single step object into multiple step objects
 * @param step step to split
 * @param split_character character to use as a delimiter between steps
 */
function splitStepObject<T extends StepLike>(step: T, split_character: string): T[] {
    const parts = (step.instruction ?? '').split(split_character).filter(part => part.trim() !== '')
    // nothing to split: the step stays as it is, with its ingredients
    if (parts.length === 0) return [step]

    // the first part stays the original step, with everything it has; the others are new steps
    return parts.map((part, index) => index === 0 ? {...step, instruction: part} : {
        instruction: part,
        ingredients: [],
        time: 0,
        showIngredientsTable: useUserPreferenceStore().userSettings.showStepIngredients!,
    } as unknown as T)
}

/**
 * Splits all steps of a given recipe_json at the split character (e.g. \n or \n\n)
 * @param split_character character to split steps at
 */
export function splitAllSteps<T extends StepLike>(orig_steps: T[], split_character: string) {
    let steps: T[] = []
    if (orig_steps) {
        orig_steps.forEach(step => {
            steps = steps.concat(splitStepObject(step, split_character))
        })
        orig_steps.splice(0, orig_steps.length, ...inListOrder(steps)) // replace all steps with the split steps
    } else {
        const {addMessage, t} = useMessageStore()
        addMessage(MessageType.ERROR, t('NoStepsToSplit'))
    }

}

/**
 * runs a change to all steps (split all, merge all) and offers to undo it in the snackbar
 * @param recipe returns the recipe whose steps are changed
 * @param change changes its list of steps, in place or by replacing it
 * @param texts what the snackbar says was done, its button, and what is said when it can no longer be undone
 */
export function changeStepsWithUndo<T extends StepLike>(recipe: () => {steps: T[]} | undefined, change: () => void, texts: {done: string, undo: string, gone: string}) {
    const target = recipe()!
    // copies down to the food and unit: steps and ingredients are edited in place, and so is an imported food's or unit's name
    const copyIngredient = (i: any) => ({...i, ...(i.food ? {food: {...i.food}} : {}), ...(i.unit ? {unit: {...i.unit}} : {})})
    const before = target.steps.map(step => ({...step, ...(step.ingredients ? {ingredients: step.ingredients.map(copyIngredient)} : {})}))
    change()
    if (target.steps.length === before.length && target.steps.every((step, i) => step.instruction === before[i].instruction)) return

    useMessageStore().addMessage(MessageType.SUCCESS, texts.done, 6000, {}, {
        label: texts.undo,
        callback: () => {
            // a saved or newly loaded recipe is another object: its steps are left alone
            if (recipe() === target) {
                target.steps.splice(0, target.steps.length, ...before)
            } else {
                useMessageStore().addMessage(MessageType.WARNING, texts.gone, 6000)
            }
        },
    })
}

/**
 * Splits the given step at the split character (e.g. \n or \n\n)
 * @param step step to split
 * @param split_character character to use as a delimiter between steps
 */
export function splitStep<T extends StepLike>(steps: T[], step: T, split_character: string) {
    if (steps) {
        let old_index = steps.findIndex(x => x === step)
        // splice(-1, ...) would replace the last step
        if (old_index === -1) return
        let new_steps = splitStepObject(step, split_character)
        steps.splice(old_index, 1, ...new_steps)
        steps.splice(0, steps.length, ...inListOrder(steps))
    } else {
        const {addMessage, t} = useMessageStore()
        addMessage(MessageType.ERROR, t('NoStepsToSplit'))
    }
}

/**
 * merge two given steps into the first one and return it
 * @param step1
 * @param step2
 */
export function mergeStep(step1: Step, step2: Step) {
    if (step2.instruction){
        step1.instruction = [step1.instruction, step2.instruction].filter(Boolean).join('\n')
    }
    step1.ingredients = inListOrder(step1.ingredients.concat(step2.ingredients))
    return step1
}

/**
 * Merge all steps of a given steps array into one
 */
export function mergeAllSteps<T extends StepLike>(steps: T[]): T[] {
    if (steps.length > 1) {
        steps[0].instruction = steps.map(s => s.instruction).join('\n')
        steps[0].ingredients = inListOrder(steps.flatMap(s => s.ingredients ?? []))
        steps = [steps[0]]
    } else {
        const {addMessage, t} = useMessageStore()
        addMessage(MessageType.ERROR, t('NoStepsToMerge'))
    }

    return steps
}