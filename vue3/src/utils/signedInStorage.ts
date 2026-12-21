/**
 * Where UserPreferenceStore keeps who is signed in and which space is active (local storage, through useStorage).
 * Code that only needs to tell one user or space from another reads these two entries itself instead of depending on the store.
 */
export const USER_PREFERENCE_KEY = 'TANDOOR_USER_PREFERENCE'
export const ACTIVE_SPACE_KEY = 'TANDOOR_ACTIVE_SPACE'
