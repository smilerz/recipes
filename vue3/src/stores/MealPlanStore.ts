import {acceptHMRUpdate, defineStore} from "pinia"
import {MealPlan} from "@/openapi";
import {api} from "@/api/client";
import {computed, ref, watch} from "vue";
import {useStorage} from "@vueuse/core";
import {DateTime} from "luxon";
import {findPrepGapSubs, type PrepSub} from "@/utils/mealplan_prep";
import {ErrorMessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";
import {ACTIVE_SPACE_KEY, USER_PREFERENCE_KEY} from "@/utils/signedInStorage";
import {CacheSpan, FRESH_MS, addSpan, covers, invalidateSpans, isoDay, overlaps, parseCache, pruneToSpans, serializeCache} from "@/utils/meal_plan_cache";


const _STORE_ID = "meal_plan_store"
const _CACHE_KEY = "TANDOOR_MEAL_PLAN_CACHE"


export const useMealPlanStore = defineStore(_STORE_ID, () => {

    let plans = ref(new Map<number, MealPlan>)
    let currently_updating = ref([new Date(0), new Date(0)])
    const loading = ref(false)

    const lastStartDate = ref(new Date())
    const lastEndDate = ref(new Date())

    // ---- what was loaded is kept in local storage (per user and space) so a visit shows it at once; days fetched less than FRESH_MS ago are not asked for again
    const cache = useStorage(_CACHE_KEY, '')
    const spans = ref<CacheSpan[]>([])
    // the days (ISO) whose last load failed, and why; and for each day the number of the newest load that asked for it
    const failures = ref(new Map<string, unknown>())
    const newestAsk = new Map<string, number>()
    let asks = 0
    const signedInUser = useStorage(USER_PREFERENCE_KEY, {} as {user?: {id?: number}}) // the same entries UserPreferenceStore keeps; read here so this store does not depend on it
    const activeSpace = useStorage(ACTIVE_SPACE_KEY, {} as {id?: number})
    const owner = computed(() => (signedInUser.value?.user?.id !== undefined && activeSpace.value?.id !== undefined ? `${signedInUser.value.user.id}:${activeSpace.value.id}` : null))

    watch(owner, (now, before) => {
        if (before !== undefined && now !== before) { // another space or a sign-out: nothing of the old one stays
            plans.value = new Map()
            spans.value = []
            failures.value = new Map()
            newestAsk.clear()
            if (now === null) cache.value = ''
        }
        const kept = now !== null && cache.value ? parseCache(cache.value) : null
        if (kept && kept.owner === now) {
            kept.plans.forEach(p => plans.value.set(p.id!, p))
            spans.value = kept.spans
        }
    }, {immediate: true})

    watch([plans, spans], () => {
        if (owner.value === null) return
        cache.value = serializeCache({owner: owner.value, plans: pruneToSpans([...plans.value.values()], spans.value), spans: spans.value})
    }, {deep: true})

    /** the next ask for any day goes to the server (something changed that the store did not see); what is kept stays shown */
    function invalidateCache() {
        spans.value = invalidateSpans(spans.value)
    }

    const planList = computed(() => {
        let plan_list = [] as MealPlan[]

        plans.value.forEach((plan: MealPlan, key: number) => {
            plan_list.push(plan)
        })

        return plan_list
    })

    /**
     * based on the last API refresh period, refresh the meal plan list
     */
    function refreshLastUpdatedPeriod() {
        refreshFromAPI(lastStartDate.value, lastEndDate.value, true)
    }

    /** every day was fetched less than FRESH_MS ago: no need to ask again */
    function isFresh(from_date: Date, to_date: Date) {
        return covers(spans.value, isoDay(from_date), isoDay(to_date), Date.now(), FRESH_MS)
    }

    /** every day is kept (however long ago it was fetched) */
    function isKept(from_date: Date, to_date: Date) {
        return covers(spans.value, isoDay(from_date), isoDay(to_date), Date.now())
    }

    function daysOf(from_date: Date, to_date: Date): string[] {
        const days = [] as string[]
        const last = isoDay(to_date)
        for (let day = DateTime.fromJSDate(from_date); day.toISODate()! <= last; day = day.plus({days: 1})) days.push(day.toISODate()!)
        return days
    }

    /** a load of these days starts: what failed before no longer applies to them. Returns the number of this load */
    function startAsk(from_date: Date, to_date: Date) {
        const ask = ++asks
        daysOf(from_date, to_date).forEach(day => {
            newestAsk.set(day, ask)
            failures.value.delete(day)
        })
        return ask
    }

    /** whether the last load of any of these days failed, for a screen that shows them; it is asked again with refreshFromAPI or loadRange */
    function failureIn(from_date: Date, to_date: Date): {error: unknown} | undefined {
        if (!failures.value.size) return undefined
        const day = daysOf(from_date, to_date).find(d => failures.value.has(d))
        return day === undefined ? undefined : {error: failures.value.get(day)}
    }

    function refreshFromAPI(from_date: Date, to_date: Date, force: boolean = false) {
        if (currently_updating.value[0] !== from_date || currently_updating.value[1] !== to_date) {
            lastStartDate.value = from_date
            lastEndDate.value = to_date

            if (!force && isFresh(from_date, to_date)) return Promise.resolve()

            currently_updating.value = [from_date, to_date] // certainly no perfect check but better than nothing
            loading.value = true
            const kept = isKept(from_date, to_date)
            if (!kept) { // nothing of these days is known: start empty
                plans.value = new Map<number, MealPlan>()
                spans.value = []
            }
            return recLoadMealPlans(from_date, to_date, startAsk(from_date, to_date), 1, kept ? [] : null)
        }
        return new Promise(() => {
        })
    }

    /**
     * load a date range and add it to the entries already loaded (refreshFromAPI replaces them instead)
     * used by the phone's day list, which grows in both directions without blanking what is on screen
     */
    function loadRange(from_date: Date, to_date: Date, force: boolean = false) {
        if (!force && isFresh(from_date, to_date)) return Promise.resolve()
        loading.value = true
        return recLoadMealPlans(from_date, to_date, startAsk(from_date, to_date), 1, isKept(from_date, to_date) ? [] : null)
    }

    /**
     * @param collected set when the days were kept: the answer replaces what was kept for them once it is complete, so the screen is never blanked
     *  and an entry deleted elsewhere goes; null adds each page to the entries as it arrives
     */
    function recLoadMealPlans(from_date: Date, to_date: Date, ask: number, page: number = 1, collected: MealPlan[] | null = null): Promise<any> {
        return api().apiMealPlanList({
            fromDate: DateTime.fromJSDate(from_date).toISODate() as string,
            toDate: DateTime.fromJSDate(to_date).toISODate() as string,
            pageSize: 100,
            page: page
        }).then(r => {
            r.results.forEach((p) => {
                if (collected) collected.push(p)
                else plans.value.set(p.id!, p)
            })

            if (r.next) {
                return recLoadMealPlans(from_date, to_date, ask, page + 1, collected)
            } else {
                if (collected) {
                    const from = isoDay(from_date)
                    const to = isoDay(to_date)
                    const answered = new Set(collected.map(p => p.id!))
                    ;[...plans.value.values()].filter(p => overlaps(p, from, to) && !answered.has(p.id!)).forEach(p => plans.value.delete(p.id!))
                    collected.forEach(p => plans.value.set(p.id!, p))
                }
                spans.value = addSpan(spans.value, isoDay(from_date), isoDay(to_date), Date.now())
                daysOf(from_date, to_date).forEach(day => failures.value.delete(day))
                loading.value = false
                currently_updating.value = [new Date(0), new Date(0)]
            }

        }).catch((err) => {
            daysOf(from_date, to_date).filter(day => newestAsk.get(day) === ask).forEach(day => failures.value.set(day, err))
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
            loading.value = false
            currently_updating.value = [new Date(0), new Date(0)]
        })
    }

    // the dishes on the plan whose sub-recipes are not planned (plan id -> names), shown as a warning on the day list and calendar
    // ---- what recipes are related to, and the plans they already have: asked for once, shared by the warnings and the Prep section
    // a recipe's sub-recipes, asked for once (and a lookup that is still on its way is shared, not asked for again)
    const relatedCache = new Map<number, PrepSub[]>()
    const relatedLookups = new Map<number, Promise<{id: number, name: string}[]>>()

    function rememberRelated(recipeId: number, related: PrepSub[]) {
        relatedCache.set(recipeId, related)
        relatedLookups.set(recipeId, Promise.resolve(related))
    }

    function relatedOf(recipeId: number): Promise<PrepSub[]> {
        let lookup = relatedLookups.get(recipeId)
        if (!lookup) {
            lookup = api().apiRecipeRelatedList({id: recipeId}).then(list => {
                const related = list.map(r => ({id: r.id!, name: r.name}))
                relatedCache.set(recipeId, related)
                return related
            }).catch(err => {
                relatedLookups.delete(recipeId)  // a failed lookup is not kept: the next asker tries again
                throw err
            })
            relatedLookups.set(recipeId, lookup)
        }
        return lookup
    }

    // The plans of a recipe, by recipe and then plan id, with the stretch of days that was asked for each recipe and when. Plans can be
    // made or changed elsewhere (another device or tab), so what was asked is trusted for a minute.
    const RECIPE_PLANS_TRUSTED_MS = 60_000
    const recipePlans = new Map<number, Map<number, MealPlan>>()
    const recipePlansAsked = new Map<number, {from: DateTime, to: DateTime, at: number}>()
    // lookups run one after another, so callers that ask at the same time share what the first one found
    let plannedQueue: Promise<unknown> = Promise.resolve()

    async function fetchPlansOf(recipeIds: number[], from: DateTime, to: DateTime): Promise<MealPlan[]> {
        const found: MealPlan[] = []
        for (let page = 1; ; page++) {
            const r = await api().apiMealPlanList({
                recipe: recipeIds.map(String),
                fromDate: from.toISODate()!,
                toDate: to.toISODate()!,
                pageSize: 200,
                ...(page > 1 ? {page} : {}),
            })
            found.push(...(r.results ?? []))
            if (!r.next) return found
        }
    }

    async function lookUpPlanned(recipeIds: number[], from: Date, to: Date): Promise<Map<number, MealPlan[]>> {
        const fromDay = DateTime.fromJSDate(from).startOf('day')
        const toDay = DateTime.fromJSDate(to).startOf('day')
        const wanted = [...new Set(recipeIds)]
        const now = Date.now()
        const missing = wanted.filter(id => {
            const asked = recipePlansAsked.get(id)
            return !asked || now - asked.at > RECIPE_PLANS_TRUSTED_MS || asked.from > fromDay || asked.to < toDay
        })
        if (missing.length) {
            // one request for everything that is missing, over the widest stretch any of it has had or now needs
            const stretches = missing.flatMap(id => recipePlansAsked.get(id) ?? [])
            const wideFrom = DateTime.min(fromDay, ...stretches.map(asked => asked.from))
            const wideTo = DateTime.max(toDay, ...stretches.map(asked => asked.to))
            const found = await fetchPlansOf(missing, wideFrom, wideTo)
            missing.forEach(id => {
                recipePlans.set(id, new Map(found.filter(p => p.recipe?.id === id).map(p => [p.id!, p])))
                recipePlansAsked.set(id, {from: wideFrom, to: wideTo, at: Date.now()})
            })
        }
        return new Map(wanted.map(id => [id, [...(recipePlans.get(id)?.values() ?? [])]
            .filter(p => {
                const day = DateTime.fromJSDate(p.toDate ?? p.fromDate).startOf('day')
                return day >= fromDay && day <= toDay
            })
            .sort((a, b) => a.fromDate.getTime() - b.fromDate.getTime())]))
    }

    /**
     * the plans each of the recipes has from the first day to the last, in one request for all that are not known yet
     * (for the sub-recipes of a dish: what is already planned before it)
     */
    function plannedFor(recipeIds: number[], from: Date, to: Date): Promise<Map<number, MealPlan[]>> {
        const run = plannedQueue.then(() => lookUpPlanned(recipeIds, from, to))
        plannedQueue = run.catch(() => undefined)
        return run
    }

    /** the plans of these recipes were changed in a way the store did not see: ask again next time */
    function invalidateRecipePlans(recipeIds: number[]) {
        recipeIds.forEach(id => {
            recipePlans.delete(id)
            recipePlansAsked.delete(id)
        })
    }

    /** plans that were just made or changed, for the recipes whose plans are held */
    function upsertRecipePlans(changed: MealPlan[]) {
        changed.forEach(plan => {
            const held = plan.recipe?.id != undefined ? recipePlans.get(plan.recipe.id) : undefined
            if (held && plan.id != undefined) held.set(plan.id, plan)
        })
    }

    function removeRecipePlan(plan: MealPlan) {
        if (plan.recipe?.id != undefined && plan.id != undefined) recipePlans.get(plan.recipe.id)?.delete(plan.id)
    }

    const prepGaps = ref(new Map<number, string[]>())
    // the same gaps as the sub-recipes themselves, for planning them from the warning
    const prepGapSubs = ref(new Map<number, PrepSub[]>())
    // the dishes from today on and the foods each is missing (plan id -> names), shown beside the prep gaps
    const missingFoods = ref(new Map<number, string[]>())
    // the same foods by id, in the same order, for acting on them
    const missingFoodIds = ref(new Map<number, number[]>())
    let prepGapsRun = 0

    /** What is on hand against the dishes of these days, asked fresh each time (the pantry changes without the plan). Never an error: without it there is just no cue. */
    async function readinessOf(from: DateTime, to: DateTime) {
        try {
            return await api().apiMealPlanReadinessRetrieve({fromDate: from.toISODate()!, toDate: to.toISODate()!})
        } catch (err) {
            return null
        }
    }

    /**
     * Work out which of the dishes loaded from today on are missing a sub-recipe. It is a hint, never an error: when
     * the lookup fails there are no gaps and nothing is shown.
     */
    async function refreshPrepGaps(): Promise<void> {
        const run = ++prepGapsRun
        const today = DateTime.now().startOf('day')
        const upcoming = planList.value.filter(p => p.recipe?.id != undefined && DateTime.fromJSDate(p.toDate ?? p.fromDate).startOf('day') >= today)
        try {
            const recipeIds = [...new Set(upcoming.map(p => p.recipe!.id!))]
            const lastDayOfDishes = DateTime.max(...upcoming.map(p => DateTime.fromJSDate(p.toDate ?? p.fromDate))) ?? today
            const readiness = upcoming.length ? await readinessOf(today, lastDayOfDishes) : null
            if (run !== prepGapsRun) return  // a newer look has started: what this one found is already out of date
            // the sub-recipes come with the readiness; a recipe it does not cover (or all of them, when it failed) is asked for on its own
            const recipeOfPlan = new Map(upcoming.map(p => [p.id, p.recipe!.id!]))
            const covered = new Set<number>()
            for (const entry of readiness?.plans ?? []) {
                const recipeId = recipeOfPlan.get(entry.id)
                if (recipeId == undefined || !entry.relatedRecipes) continue
                rememberRelated(recipeId, entry.relatedRecipes.map(r => ({id: r.id!, name: r.name})))
                covered.add(recipeId)
            }
            await Promise.all(recipeIds.filter(id => !covered.has(id)).map(relatedOf))
            const prepared = new Set(readiness?.preparedRecipeIds ?? [])
            const subRecipeIds = [...new Set(recipeIds.flatMap(id => relatedCache.get(id) ?? []).map(r => r.id))]
            let planned: MealPlan[] = []
            if (subRecipeIds.length) {
                const lastDay = DateTime.max(...upcoming.map(p => DateTime.fromJSDate(p.toDate ?? p.fromDate))) ?? today
                planned = [...(await plannedFor(subRecipeIds, today.toJSDate(), lastDay.toJSDate())).values()].flat()
            }
            if (run === prepGapsRun) {
                prepGapSubs.value = findPrepGapSubs({plans: upcoming, related: relatedCache, planned, today: today.toJSDate(), prepared})
                prepGaps.value = new Map([...prepGapSubs.value].map(([id, subs]): [number, string[]] => [id, subs.map(sub => sub.name)]))
                missingFoods.value = new Map((readiness?.plans ?? []).filter(entry => entry.id != undefined && entry.missingFoods.length).map((entry): [number, string[]] => [entry.id!, entry.missingFoods]))
                missingFoodIds.value = new Map((readiness?.plans ?? []).filter(entry => entry.id != undefined && entry.missingFoodIds?.length).map((entry): [number, number[]] => [entry.id!, entry.missingFoodIds]))
            }
        } catch (err) {
            if (run === prepGapsRun) {
                prepGaps.value = new Map()
                prepGapSubs.value = new Map()
                missingFoods.value = new Map()
                missingFoodIds.value = new Map()
            }
        }
    }

    function createOrUpdate(object: MealPlan) {
        if (object.id == undefined) {
            return createObject(object)
        } else {
            return updateObject(object)
        }
    }

    function createObject(object: MealPlan) {
        loading.value = true
        return api().apiMealPlanCreate({mealPlan: object}).then((r) => {
            useMessageStore().addPreparedMessage(PreparedMessage.CREATE_SUCCESS)
            plans.value.set(r.id!, r)
            upsertRecipePlans([r])
            return r
        }).catch((err) => {
            useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
        }).finally(() => {
            loading.value = false
        })
    }

    function updateObject(object: MealPlan) {
        return api().apiMealPlanUpdate({id: object.id!, mealPlan: object}).then((r) => {
            useMessageStore().addPreparedMessage(PreparedMessage.UPDATE_SUCCESS)
            plans.value.set(r.id!, r)
            upsertRecipePlans([r])
        }).catch((err) => {
            useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        })
    }

    function deleteObject(object: MealPlan) {
        loading.value = true
        return api().apiMealPlanDestroy({id: object.id!}).then((r) => {
            useMessageStore().addPreparedMessage(PreparedMessage.DELETE_SUCCESS)
            plans.value.delete(object.id!)
            removeRecipePlan(object)
        }).catch((err) => {
            useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
        }).finally(() => {
            loading.value = false
        })
    }

    return {plans, invalidateCache, currently_updating, planList, loading, prepGaps, prepGapSubs, missingFoods, missingFoodIds, refreshPrepGaps, relatedOf, plannedFor, invalidateRecipePlans, upsertRecipePlans, removeRecipePlan, refreshFromAPI, loadRange, failureIn, createObject, updateObject, deleteObject, refreshLastUpdatedPeriod, createOrUpdate}
})

// enable hot reload for store
if (import.meta.hot) {
    import.meta.hot.accept(acceptHMRUpdate(useMealPlanStore, import.meta.hot))
}