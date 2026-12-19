import type {RouteLocationNormalized} from 'vue-router'

type ScrollPosition = {left?: number, top?: number}

/**
 * Where a page starts: back and forward return to where it was left, a different page starts at the top, and a change of query only
 * (filters, sorting, paging) leaves the page where it is.
 */
export function scrollBehavior(to: RouteLocationNormalized, from: RouteLocationNormalized, savedPosition: ScrollPosition | null) {
    if (savedPosition) return savedPosition
    return to.path === from.path ? false : {top: 0}
}
