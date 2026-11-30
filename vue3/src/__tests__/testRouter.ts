/**
 * A router with an in-memory history for a test. The routes a test needs come first; a catch-all after them means the
 * initial navigation (and any link a test follows) always matches something, instead of warning "No match found".
 */
import {createMemoryHistory, createRouter, type RouteRecordRaw} from 'vue-router'

export function createTestRouter(routes: RouteRecordRaw[] = []) {
    return createRouter({
        history: createMemoryHistory(),
        routes: [...routes, {path: '/:pathMatch(.*)*', component: {template: '<div/>'}}],
    })
}
