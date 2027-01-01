import {ApiApi} from "@/openapi"

/**
 * The one place the generated client is built (guard: __tests__/apiClient.test.ts). A function, not one shared object: a test that mocks
 * ApiApi sets its mock after this module is loaded, and each call takes the class as it is then.
 */
export const api = () => new ApiApi()
