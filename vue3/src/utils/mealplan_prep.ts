import {DateTime} from "luxon";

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
