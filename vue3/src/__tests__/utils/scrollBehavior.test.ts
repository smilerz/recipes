import {describe, expect, it} from 'vitest'
import type {RouteLocationNormalized} from 'vue-router'
import {scrollBehavior} from '@/utils/scrollBehavior'

const at = (path: string) => ({path}) as RouteLocationNormalized

describe('scrollBehavior', () => {
    it('starts a different page at the top', () => {
        expect(scrollBehavior(at('/list/Food'), at('/advanced-search'), null)).toEqual({top: 0})
    })

    it('goes back to where the page was left', () => {
        expect(scrollBehavior(at('/advanced-search'), at('/recipe/1'), {left: 0, top: 640})).toEqual({left: 0, top: 640})
    })

    // filters, sorting and paging rewrite the query of the page being looked at
    it('stays put when only the query changes', () => {
        expect(scrollBehavior(at('/advanced-search'), at('/advanced-search'), null)).toBe(false)
    })
})
