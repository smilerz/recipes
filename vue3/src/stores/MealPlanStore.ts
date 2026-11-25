import {acceptHMRUpdate, defineStore} from "pinia"
import {ApiApi, MealPlan} from "@/openapi";
import {computed, ref} from "vue";
import {DateTime} from "luxon";
import {findPrepGaps} from "@/utils/mealplan_prep";
import {ErrorMessageType, MessageType, PreparedMessage, useMessageStore} from "@/stores/MessageStore";


const _STORE_ID = "meal_plan_store"
const _LOCAL_STORAGE_KEY = "MEAL_PLAN_CLIENT_SETTINGS"


export const useMealPlanStore = defineStore(_STORE_ID, () => {

    let plans = ref(new Map<number, MealPlan>)
    let currently_updating = ref([new Date(0), new Date(0)])
    const loading = ref(false)
    let settings = ref({})

    const lastStartDate = ref(new Date())
    const lastEndDate = ref(new Date())

    const planList = computed(() => {
        let plan_list = [] as MealPlan[]

        plans.value.forEach((plan: MealPlan, key: number) => {
            plan_list.push(plan)
        })

        return plan_list
    })

    const empty_meal_plan = computed(() => {
        return {
            from_date: null,
            to_date: null,
            id: -1,
            meal_type: null,
            note: "",
            note_markdown: "",
            recipe: null,
            servings: 1,
            shared: [],
            title: "",
            title_placeholder: "Title", // meal plan edit modal should be improved to not need this
        }
    })

    // const client_settings = computed(() => {
    //     if (this.settings === null) {
    //         this.settings = this.loadClientSettings()
    //     }
    //     return this.settings
    // })

    /**
     * based on the last API refresh period, refresh the meal plan list
     */
    function refreshLastUpdatedPeriod() {
        refreshFromAPI(lastStartDate.value, lastEndDate.value)
    }

    function refreshFromAPI(from_date: Date, to_date: Date) {
        if (currently_updating.value[0] !== from_date || currently_updating.value[1] !== to_date) {
            lastStartDate.value = from_date
            lastEndDate.value = to_date

            currently_updating.value = [from_date, to_date] // certainly no perfect check but better than nothing
            loading.value = true
            plans.value = new Map<number, MealPlan>()
            return recLoadMealPlans(from_date, to_date)
        }
        return new Promise(() => {
        })
    }

    /**
     * load a date range and add it to the entries already loaded (refreshFromAPI replaces them instead)
     * used by the phone's day list, which grows in both directions without blanking what is on screen
     */
    function loadRange(from_date: Date, to_date: Date) {
        loading.value = true
        return recLoadMealPlans(from_date, to_date)
    }

    function recLoadMealPlans(from_date: Date, to_date: Date, page: number = 1): Promise<any> {
        const api = new ApiApi()
        return api.apiMealPlanList({
            fromDate: DateTime.fromJSDate(from_date).toISODate() as string,
            toDate: DateTime.fromJSDate(to_date).toISODate() as string,
            pageSize: 100,
            page: page
        }).then(r => {
            r.results.forEach((p) => {
                plans.value.set(p.id!, p)
            })

            if (r.next) {
                return recLoadMealPlans(from_date, to_date, page + 1)
            } else {
                loading.value = false
                currently_updating.value = [new Date(0), new Date(0)]
            }

        }).catch((err) => {
            useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
        })
    }

    // the dishes on the plan whose sub-recipes are not planned (plan id -> names), shown as a warning on the day list and calendar
    const prepGaps = ref(new Map<number, string[]>())
    // a recipe's sub-recipes, asked for once
    const relatedCache = new Map<number, {id: number, name: string}[]>()
    let prepGapsRun = 0

    /**
     * Work out which of the dishes loaded from today on are missing a sub-recipe. It is a hint, never an error: when
     * the lookup fails there are no gaps and nothing is shown.
     */
    async function refreshPrepGaps(): Promise<void> {
        const run = ++prepGapsRun
        const today = DateTime.now().startOf('day')
        const upcoming = planList.value.filter(p => p.recipe?.id != undefined && DateTime.fromJSDate(p.toDate ?? p.fromDate).startOf('day') >= today)
        try {
            const api = new ApiApi()
            const recipeIds = [...new Set(upcoming.map(p => p.recipe!.id!))]
            await Promise.all(recipeIds.filter(id => !relatedCache.has(id)).map(async id => {
                relatedCache.set(id, (await api.apiRecipeRelatedList({id})).map(r => ({id: r.id!, name: r.name})))
            }))
            const subRecipeIds = [...new Set(recipeIds.flatMap(id => relatedCache.get(id) ?? []).map(r => r.id))]
            let planned: MealPlan[] = []
            if (subRecipeIds.length) {
                const lastDay = DateTime.max(...upcoming.map(p => DateTime.fromJSDate(p.toDate ?? p.fromDate))) ?? today
                planned = (await api.apiMealPlanList({
                    recipe: subRecipeIds.map(String),
                    fromDate: today.toISODate()!,
                    toDate: lastDay.toISODate()!,
                    pageSize: 200,
                })).results ?? []
            }
            if (run === prepGapsRun) prepGaps.value = findPrepGaps({plans: upcoming, related: relatedCache, planned, today: today.toJSDate()})
        } catch (err) {
            if (run === prepGapsRun) prepGaps.value = new Map()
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
        const api = new ApiApi()
        loading.value = true
        return api.apiMealPlanCreate({mealPlan: object}).then((r) => {
            useMessageStore().addPreparedMessage(PreparedMessage.CREATE_SUCCESS)
            plans.value.set(r.id!, r)
            return r
        }).catch((err) => {
            useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
        }).finally(() => {
            loading.value = false
        })
    }

    function updateObject(object: MealPlan) {
        const api = new ApiApi()
        return api.apiMealPlanUpdate({id: object.id!, mealPlan: object}).then((r) => {
            useMessageStore().addPreparedMessage(PreparedMessage.UPDATE_SUCCESS)
            plans.value.set(r.id!, r)
        }).catch((err) => {
            useMessageStore().addError(ErrorMessageType.UPDATE_ERROR, err)
        })
    }

    function deleteObject(object: MealPlan) {
        const api = new ApiApi()
        loading.value = true
        return api.apiMealPlanDestroy({id: object.id!}).then((r) => {
            useMessageStore().addPreparedMessage(PreparedMessage.DELETE_SUCCESS)
            plans.value.delete(object.id!)
        }).catch((err) => {
            useMessageStore().addError(ErrorMessageType.DELETE_ERROR, err)
        }).finally(() => {
            loading.value = false
        })
    }

    // function updateClientSettings(settings) {
    //     this.settings = settings
    //     localStorage.setItem(_LOCAL_STORAGE_KEY, JSON.stringify(this.settings))
    // }
    //
    // function loadClientSettings() {
    //     let s = localStorage.getItem(_LOCAL_STORAGE_KEY)
    //     if (s === null) {
    //         return {
    //             displayPeriodUom: "week",
    //             displayPeriodCount: 3,
    //             startingDayOfWeek: 1,
    //             displayWeekNumbers: true,
    //         }
    //     } else {
    //         return JSON.parse(s)
    //     }
    // }
    return {plans, currently_updating, planList, loading, prepGaps, refreshPrepGaps, refreshFromAPI, loadRange, createObject, updateObject, deleteObject, refreshLastUpdatedPeriod, createOrUpdate}
})

// enable hot reload for store
if (import.meta.hot) {
    import.meta.hot.accept(acceptHMRUpdate(useMealPlanStore, import.meta.hot))
}