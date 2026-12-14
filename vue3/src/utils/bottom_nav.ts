import {ref} from 'vue'

/**
 * The pages with a button of their own in the phone's bottom bar. The one list draws the bar (before its menu button) and says which pages
 * have no Back: they are where you start from.
 */
export const BOTTOM_NAV_PAGES = [
    {route: 'StartPage', icon: 'fa-fw fas fa-book'},
    {route: 'MealPlanPage', icon: 'fa-fw fas fa-calendar-alt'},
    {route: 'ShoppingListPage', icon: 'fa-fw fas fa-shopping-cart'},
]

/** the route being shown; the app keeps it (see Tandoor.vue) */
export const currentPageName = ref<string | undefined>(undefined)
