import {ref} from 'vue'
import {AccessToken} from '@/openapi'
import {api} from '@/api/client'

const FIVE_YEARS_MS = 5 * 365 * 24 * 60 * 60 * 1000

// the look-up on its way for each scope, so two places that load at once do not each create a token
const pending = new Map<string, Promise<AccessToken>>()

/**
 * The token behind a link a person hands to another app (the calendar feed, the bookmarklet): one per purpose, found by its scope.
 * The token is part of the link's URL, so it cannot be changed under the app using it; rotate() issues a new one and says how long
 * the old one keeps working.
 */
export function useLinkToken(scope: 'mealplan' | 'bookmarklet') {
    const id = ref<number | undefined>()
    const token = ref('')
    const created = ref<Date | undefined>()
    const expires = ref<Date | undefined>()
    const loading = ref(false)

    function use(accessToken: AccessToken) {
        id.value = accessToken.id
        token.value = accessToken.token
        created.value = accessToken.created
        expires.value = accessToken.expires
    }

    async function findOrCreate(): Promise<AccessToken> {
        const now = Date.now()
        const current = (await api().apiAccessTokenList())
            .filter(t => t.scope === scope && t.expires.getTime() > now)
            .sort((a, b) => b.created.getTime() - a.created.getTime())[0]

        return current ?? await api().apiAccessTokenCreate({accessToken: {scope, expires: new Date(now + FIVE_YEARS_MS)} as AccessToken})
    }

    /** The newest token of this scope that is still valid, or a new one when there is none. */
    async function load() {
        loading.value = true
        try {
            let request = pending.get(scope)
            if (!request) {
                request = findOrCreate().finally(() => pending.delete(scope))
                pending.set(scope, request)
            }
            use(await request)
        } finally {
            loading.value = false
        }
    }

    /** Replace the token; the old one keeps working for graceDays more days (0: it stops at once). */
    async function rotate(graceDays: number) {
        loading.value = true
        try {
            use(await api().apiAccessTokenRotateCreate({id: id.value!, accessTokenRotate: {graceDays}}))
        } finally {
            loading.value = false
        }
    }

    return {token, created, expires, loading, load, rotate}
}
