import { vi } from 'vitest'

const API_METHODS = [
    'apiAccessTokenList',
    'apiAccessTokenCreate',
    'apiAccessTokenRotateCreate',
    'apiUserPreferenceList',
    'apiUserPreferencePartialUpdate',
    'apiServerSettingsCurrentRetrieve',
    'apiSpaceCurrentRetrieve',
    'apiSpacePartialUpdate',
    'apiHouseholdCreate',
    'apiUserSpaceUpdate',
    'apiUserSpaceAllPersonalList',
    'apiUserSpaceCreateUserCreate',
    'apiSpaceList',
    'apiSwitchActiveSpaceRetrieve',
    'apiUnitList',
    'apiShoppingListEntryList',
    'apiShoppingListEntryCreate',
    'apiShoppingListEntryUpdate',
    'apiShoppingListEntryDestroy',
    'apiShoppingListEntryBulkCreate',
    'apiSupermarketCategoryList',
    'apiSupermarketList',
    'apiShoppingListList',
    'apiShoppingListRecipeDestroy',
    'apiFoodUpdate',
    'apiFoodBatchUpdateUpdate',
    'apiMealPlanList',
    'apiMealPlanCreate',
    'apiMealPlanUpdate',
    'apiMealPlanPartialUpdate',
    'apiMealPlanDestroy',
    'apiRecipeList',
    'apiRecipeRetrieve',
    'apiRecipeSearchList',
    'apiRecipeBookList',
    'apiRecipeBookRetrieve',
    'apiRecipeBookEntryList',
    'apiViewLogCreate',
    'apiRecipeImportList',
    'apiCustomFilterList',
    'apiKeywordList',
    'apiMealTypeList',
    'apiCookLogCreate',
    'apiCookLogList',
    'apiRecipeStatsRetrieve',
    'apiRecipeBatchUpdateUpdate',
    'apiFoodRetrieve',
    'apiFoodList',
    'apiFoodCreate',
    'apiFoodCreateFromRecipeCreate',
    'apiFoodDestroy',
    'apiUnitRetrieve',
    'apiIngredientList',
    'apiIngredientUpdate',
    'apiIngredientDestroy',
    'apiImportOpenDataRetrieve',
    'apiImportOpenDataCreate',
    'apiFoodPartialUpdate',
    'apiInventoryLocationList',
    'apiInventoryEntryList',
    'apiInventoryEntryGroupedList',
    'apiInventoryEntryCreate',
    'apiInventoryEntryRetrieve',
    'apiInventoryEntryUpdate',
    'apiInventoryEntryStockUpCreate',
    'apiInventoryEntryDrawDownCreate',
    'apiInventoryEntryPartialUpdate',
    'apiInventoryEntryDestroy',
    'apiInventoryEntryOpenCreate',
    'apiInventoryEntryOpenDestroy',
    'apiUserFileList',
    'apiExportPortableDataCreate',
    'apiExportCreate',
    'apiExportLogRetrieve',
    'apiImportPortableDataCreate',
    'apiSpaceBackupList',
    'apiSpaceBackupCreate',
    'apiSpaceBackupDestroy',
    'apiSpaceBackupRestoreCreate',
    'apiSpaceBackupRestorePreviewCreate',
] as const

function buildApiMock(): Record<string, ReturnType<typeof vi.fn>> {
    const mock = {} as Record<string, ReturnType<typeof vi.fn>>
    for (const method of API_METHODS) {
        mock[method] = vi.fn().mockRejectedValue(new Error(`unmocked API call: ${method}`))
    }
    return mock
}

export const apiMock = buildApiMock()

export function resetApiMock() {
    for (const method of API_METHODS) {
        if (apiMock[method]) {
            apiMock[method].mockReset()
            apiMock[method].mockRejectedValue(new Error(`unmocked API call: ${method}`))
        }
    }
}
