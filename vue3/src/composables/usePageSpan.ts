import {inject, provide, type InjectionKey} from 'vue'

/** the props of a v-col (e.g. {md: 8}): the columns the content of a page is in */
export type PageSpan = Record<string, string | number>

export const PAGE_SPAN_KEY: InjectionKey<PageSpan> = Symbol('pageSpan')

/**
 * A page whose content is in narrower columns says so once. The bars of the page (its head and its footer, through PageColumn) read it and
 * line up with the content in the same columns; a page that says nothing has bars as wide as its container. The span is handed back, for the
 * page to use on its own columns (`v-bind`), so there is one value and not a copy in every place.
 */
export function providePageSpan(span: PageSpan): PageSpan {
    provide(PAGE_SPAN_KEY, span)
    return span
}

export function injectPageSpan(): PageSpan | undefined {
    return inject(PAGE_SPAN_KEY, undefined)
}
