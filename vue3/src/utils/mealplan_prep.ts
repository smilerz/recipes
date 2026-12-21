import {DateTime} from "luxon";
import type {MealPlan} from "@/openapi";

/**
 * the servings of a sub-recipe a dish needs: the sub-recipe's own servings scaled by the dish's factor
 * (the servings planned over the dish recipe's servings), times the fraction of it the step uses
 */
export function prepServings(args: {
    subServings: number | undefined,
    dishServings: number,
    dishRecipeServings: number | undefined,
    stepScale?: number,
}): number {
    const factor = args.dishRecipeServings ? args.dishServings / args.dishRecipeServings : 1
    return Math.round((args.subServings || 1) * factor * (args.stepScale ?? 1) * 100) / 100
}

function shortDate(date: Date): string {
    return DateTime.fromJSDate(date).toFormat('M/d')
}

/** the note on a prep entry: which dish it is for, and on which day */
export function prepNote(dishName: string, date: Date): string {
    return `for ${dishName} ${shortDate(date)}`
}

/** adds another dish to a prep entry's note, so one batch can say it serves several */
export function appendDishToNote(note: string | undefined, dishName: string, date: Date): string {
    return note ? `${note}; ${dishName} ${shortDate(date)}` : prepNote(dishName, date)
}

/** the first moment of a date's day, so entries compare by day and not by time of day */
function dayOf(date: Date): number {
    return DateTime.fromJSDate(date).startOf('day').toMillis()
}

export type PrepSub = {id: number, name: string}

/**
 * The dishes on the plan whose sub-recipes are not planned: the entries from today on, each judged against the days between
 * today and its own date. A sub-recipe counts as planned when one of its entries touches that window. Maps the entry's id to
 * the sub-recipes that are missing, in the recipe's own order; entries with nothing missing are not in it. A sub-recipe whose food
 * is already on hand (`prepared`) needs nothing prepared, so it is never a gap.
 */
export function findPrepGapSubs(args: {
    plans: MealPlan[],
    related: Map<number, PrepSub[]>,
    planned: MealPlan[],
    today: Date,
    prepared?: Set<number>,
}): Map<number, PrepSub[]> {
    const gaps = new Map<number, PrepSub[]>()
    const todayStart = dayOf(args.today)
    for (const plan of args.plans) {
        const recipeId = plan.recipe?.id
        const dishDay = dayOf(plan.toDate ?? plan.fromDate)
        if (recipeId == undefined || plan.id == undefined || dishDay < todayStart) continue
        const missing = (args.related.get(recipeId) ?? []).filter(sub => !args.prepared?.has(sub.id) && !args.planned.some(entry =>
            entry.recipe?.id === sub.id && dayOf(entry.toDate ?? entry.fromDate) >= todayStart && dayOf(entry.fromDate) <= dishDay))
        if (missing.length) gaps.set(plan.id, missing)
    }
    return gaps
}

/** The same gaps by name: what the warning says. */
export function findPrepGaps(args: Parameters<typeof findPrepGapSubs>[0]): Map<number, string[]> {
    return new Map([...findPrepGapSubs(args)].map(([id, subs]): [number, string[]] => [id, subs.map(sub => sub.name)]))
}
