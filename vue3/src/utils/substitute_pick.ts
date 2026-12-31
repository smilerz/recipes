import {FoodSimple, Ingredient} from "@/openapi";

// Random-but-stable substitute pick, keyed by food id in sessionStorage: same food shows the same
// substitute everywhere on the site for the rest of the browser session (no flicker on a page
// refresh mid-cook), while different foods aren't all pinned to index 0. IngredientsTable's substituteChip() and
// substituteText() MUST both read this — a past bug (9a5608d2c) only wired one of them to a
// random pick, so the desktop hint and mobile chip could disagree.
const SUBSTITUTE_PICK_STORAGE_KEY = 'ingredientsTable.substitutePick'

function loadSubstitutePicks(): Record<number, number> {
    try {
        return JSON.parse(sessionStorage.getItem(SUBSTITUTE_PICK_STORAGE_KEY) ?? '{}')
    } catch {
        return {}
    }
}

export function pickSubstitute(i: Ingredient): FoodSimple | null {
    const subs = i.food?.availableSubstitutes ?? []
    if (!subs.length) return null
    const foodId = i.food?.id
    if (foodId == null) return subs[0]

    const picks = loadSubstitutePicks()
    const existing = subs.find(s => s.id === picks[foodId])
    if (existing) return existing

    const chosen = subs[Math.floor(Math.random() * subs.length)]
    if (chosen.id != null) {
        picks[foodId] = chosen.id
        try {
            sessionStorage.setItem(SUBSTITUTE_PICK_STORAGE_KEY, JSON.stringify(picks))
        } catch {
            // storage unavailable (private mode, etc.) — the pick just won't persist
        }
    }
    return chosen
}
