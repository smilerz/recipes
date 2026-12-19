import {computed, type WritableComputedRef} from 'vue'
import {useUserPreferenceStore} from '@/stores/UserPreferenceStore'

/** the sizes a list can page by */
export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100]

/**
 * How many items a list shows on a page. Each list has its own size, remembered on the device; a list nobody chose a size on has the
 * device's default, or the `fallback` of a list that pages by another size.
 */
export function usePageSize(list: string, fallback?: number): WritableComputedRef<number> {
    const settings = useUserPreferenceStore().deviceSettings
    return computed({
        get: () => settings.general_pageSizes?.[list] ?? fallback ?? settings.general_tableItemsPerPage,
        set: (size: number) => {
            settings.general_pageSizes = {...settings.general_pageSizes, [list]: size}
        },
    })
}
