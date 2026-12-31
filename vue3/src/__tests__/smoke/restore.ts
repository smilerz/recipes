/** what the helpers need of the `api` fixture: a request made with the browser's session */
export type Request = (path: string, opts?: {method?: string, body?: string}) => Promise<{status: number, body: any}>

async function send(request: Request, path: string, opts?: {method?: string, body?: string}) {
    const response = await request(path, opts)
    if (response.status < 200 || response.status >= 300) throw new Error(`${opts?.method ?? 'GET'} ${path} answered ${response.status}`)
    return response.body
}

/**
 * Reads the fields a test is about to change and returns what writes those values back. Call the result from afterEach, so that a failed
 * assertion does not leave the account changed.
 */
export async function keep(request: Request, path: string, fields: string[]): Promise<() => Promise<void>> {
    const record = await send(request, path)
    // a field the answer lacks would be left out of the write, so the change would stay without a word
    const unknown = fields.filter(field => !(field in record))
    if (unknown.length) throw new Error(`GET ${path} has no field ${unknown.join(', ')}`)
    const original = Object.fromEntries(fields.map(field => [field, record[field]]))
    return async () => {
        await send(request, path, {method: 'PATCH', body: JSON.stringify(original)})
    }
}

/** the address of the signed-in user's own preferences: both lists hold only theirs */
export async function ownPreferencePath(request: Request, collection: 'user-preference' | 'search-preference'): Promise<string> {
    const list = await send(request, `/api/${collection}/`)
    return `/api/${collection}/${list[0].user.id}/`
}
