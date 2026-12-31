import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useFileApi } from '@/composables/useFileApi'
import { ResponseError } from '@/openapi'

vi.mock('@/utils/cookie', () => ({
    getCookie: () => 'test-csrf-token',
}))

describe('useFileApi', () => {
    const realFetch = global.fetch
    let base: HTMLBaseElement
    afterEach(() => {
        global.fetch = realFetch
        base.remove()
    })
    beforeEach(() => {
        base = document.createElement('base')
        base.href = 'http://localhost:8000/'
        document.head.appendChild(base)

        vi.clearAllMocks()
    })

    describe('createOrUpdateUserFile', () => {
        it('sends POST for new file and returns UserFile', async () => {
            global.fetch = vi.fn().mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({
                    id: 5,
                    name: 'photo.jpg',
                    file: '/media/photo.jpg',
                    file_download: '/media/photo.jpg',
                    preview: '/media/photo_preview.jpg',
                    file_size_kb: 200,
                    created_by: { id: 1, username: 'testuser', first_name: '', last_name: '', display_name: 'testuser' },
                    created_at: '2026-01-01T00:00:00Z',
                }),
            })

            const { createOrUpdateUserFile, fileApiLoading } = useFileApi()
            const file = new File(['content'], 'photo.jpg')

            const result = await createOrUpdateUserFile('photo.jpg', file)

            expect(global.fetch).toHaveBeenCalledWith(
                expect.stringContaining('api/user-file/'),
                expect.objectContaining({ method: 'POST' }),
            )
            expect(result.name).toBe('photo.jpg')
            expect(fileApiLoading.value).toBe(false)
        })

        it('sends PUT when id is provided', async () => {
            global.fetch = vi.fn().mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({
                    id: 3,
                    name: 'updated.jpg',
                    file_download: '',
                    preview: '',
                    file_size_kb: 100,
                    created_by: { id: 1, username: 'testuser', display_name: 'testuser' },
                    created_at: '2026-01-01T00:00:00Z',
                }),
            })

            const { createOrUpdateUserFile } = useFileApi()
            await createOrUpdateUserFile('updated.jpg', null, 3)

            expect(global.fetch).toHaveBeenCalledWith(
                expect.stringContaining('api/user-file/3/'),
                expect.objectContaining({ method: 'PUT' }),
            )
            const init = vi.mocked(global.fetch).mock.calls[0]![1]!
            expect(init.headers).toEqual({ 'X-CSRFToken': 'test-csrf-token' })
            const body = init.body as FormData
            expect([...body.keys()]).toEqual(['name'])
            expect(body.get('name')).toBe('updated.jpg')
        })

        it('sets fileApiLoading during request', async () => {
            let resolveRequest: Function
            global.fetch = vi.fn().mockReturnValue(
                new Promise(resolve => { resolveRequest = resolve })
            )

            const { createOrUpdateUserFile, fileApiLoading } = useFileApi()
            const promise = createOrUpdateUserFile('test.jpg', null)

            expect(fileApiLoading.value).toBe(true)

            resolveRequest!({
                ok: true,
                json: () => Promise.resolve({
                    id: 1, name: 'test.jpg', file_download: '', preview: '',
                    file_size_kb: 0, created_by: { id: 1, username: 'test', display_name: 'test' },
                    created_at: '2026-01-01T00:00:00Z',
                }),
            })

            await promise
            expect(fileApiLoading.value).toBe(false)
        })
    })

    describe('patchRecipeImage', () => {
        it('PATCHes recipe-image/{id}/ with the given data and returns the RecipeImage', async () => {
            global.fetch = vi.fn().mockResolvedValue({
                ok: true,
                json: () => Promise.resolve({id: 3, is_primary: true, order: 2}),
            })

            const {patchRecipeImage} = useFileApi()
            const result = await patchRecipeImage(3, {is_primary: true})

            expect(global.fetch).toHaveBeenCalledWith(
                expect.stringContaining('api/recipe-image/3/'),
                expect.objectContaining({method: 'PATCH', body: JSON.stringify({is_primary: true})}),
            )
            expect(result.id).toBe(3)
        })

        it('throws a ResponseError on a non-ok response', async () => {
            global.fetch = vi.fn().mockResolvedValue({ok: false, status: 400})
            const {patchRecipeImage} = useFileApi()
            await expect(patchRecipeImage(9, {order: 1})).rejects.toBeTruthy()

            const error = await patchRecipeImage(9, {order: 1}).catch(e => e)
            expect(error).toBeInstanceOf(ResponseError)
            expect(error.response.status).toBe(400)
        })
    })
})

describe('useFileApi recipe images, crop data and imports', () => {
    const realFetch = global.fetch
    let base: HTMLBaseElement
    beforeEach(() => {
        base = document.createElement('base')
        base.href = 'http://localhost:8000/'
        document.head.appendChild(base)
    })
    afterEach(() => {
        global.fetch = realFetch
        base.remove()
    })

    const respond = (body: unknown, ok = true, status = 200) => {
        const fetchMock = vi.fn().mockResolvedValue({ok, status, json: () => Promise.resolve(body)})
        global.fetch = fetchMock
        return fetchMock
    }
    const sent = (fetchMock: ReturnType<typeof respond>) => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [url, init] = fetchMock.mock.calls[0]!
        return {path: String(url).replace(/^.*\/api\//, 'api/'), ...init}
    }
    const form = (body: FormData) => [...body.entries()].map(([k, v]) => [k, v instanceof File ? v.name : v])
    const csrf = {'X-CSRFToken': 'test-csrf-token'}
    const json = {...csrf, 'Content-Type': 'application/json'}
    const file = new File(['x'], 'a.jpg')
    const crop = {x: 1, y: 2, width: 3, height: 4} as any
    const userFile = {id: 5, name: 'n', file_download: '', preview: '', file_size_kb: 1, created_by: {id: 1, username: 'u', display_name: 'u'}, created_at: '2026-01-01T00:00:00Z'}

    it('sends the crop data of a user file with the upload', async () => {
        const fetchMock = respond(userFile)

        await useFileApi().createOrUpdateUserFile('n', file, undefined, crop)

        expect(form(sent(fetchMock).body as FormData)).toEqual([['name', 'n'], ['file', 'a.jpg'], ['crop_data', JSON.stringify(crop)]])
    })

    it('PATCHes the crop data of an existing user file', async () => {
        const fetchMock = respond(userFile)

        const result = await useFileApi().updateUserFileCropData(5, crop)

        expect(sent(fetchMock)).toEqual({path: 'api/user-file/5/', method: 'PATCH', headers: json, body: JSON.stringify({crop_data: crop})})
        expect(result.id).toBe(5)
    })

    it('POSTs a new recipe image, not primary and first unless told otherwise', async () => {
        const fetchMock = respond({id: 8, is_primary: true})

        const result = await useFileApi().createRecipeImage(3, file)

        const request = sent(fetchMock)
        expect([request.path, request.method, request.headers]).toEqual(['api/recipe-image/', 'POST', csrf])
        expect(form(request.body as FormData)).toEqual([['recipe', '3'], ['file', 'a.jpg'], ['is_primary', 'false'], ['order', '0']])
        expect([result.id, result.isPrimary]).toEqual([8, true])
    })

    it('sends the crop data, primary flag and order of a new recipe image', async () => {
        const fetchMock = respond({id: 8})

        await useFileApi().createRecipeImage(3, file, crop, true, 2)

        expect(form(sent(fetchMock).body as FormData)).toEqual(
            [['recipe', '3'], ['file', 'a.jpg'], ['is_primary', 'true'], ['order', '2'], ['crop_data', JSON.stringify(crop)]])
    })

    it('PATCHes the crop data of a recipe image', async () => {
        const fetchMock = respond({id: 8})

        await useFileApi().updateRecipeImageCropData(8, crop)

        expect(sent(fetchMock)).toEqual({path: 'api/recipe-image/8/', method: 'PATCH', headers: json, body: JSON.stringify({crop_data: crop})})
    })

    it('DELETEs a recipe image', async () => {
        const fetchMock = respond(undefined, true, 204)

        await useFileApi().deleteRecipeImage(8)

        expect(sent(fetchMock)).toEqual({path: 'api/recipe-image/8/', method: 'DELETE', headers: csrf})
    })

    it('has a recipe image made from a URL', async () => {
        const fetchMock = respond({id: 9})

        const result = await useFileApi().createRecipeImageFromUrl(3, 'http://x/p.jpg')

        expect(sent(fetchMock)).toEqual({path: 'api/recipe-image/from_url/', method: 'POST', headers: json, body: JSON.stringify({recipe: 3, image_url: 'http://x/p.jpg'})})
        expect(result.id).toBe(9)
    })

    it.each([[{images: ['http://x/1.jpg']}, ['http://x/1.jpg']], [{}, []]])('gives the images a source page offers: %j', async (body, images) => {
        const fetchMock = respond(body)

        expect(await useFileApi().scrapeSourceImages('http://x/page')).toEqual(images)
        expect(sent(fetchMock)).toEqual({path: 'api/recipe-from-source/', method: 'POST', headers: json, body: JSON.stringify({url: 'http://x/page'})})
    })

    it('sends a file, text, recipe and provider to the AI import', async () => {
        const fetchMock = respond({msg: 'done'})

        const result = await useFileApi().doAiImport(2, file, 'some text', '7')

        const request = sent(fetchMock)
        expect([request.path, request.method, request.headers]).toEqual(['api/ai-import/', 'POST', csrf])
        expect(form(request.body as FormData)).toEqual([['file', 'a.jpg'], ['text', 'some text'], ['recipe_id', '7'], ['ai_provider_id', '2']])
        expect(result.msg).toBe('done')
    })

    it('sends an empty file field for an AI import of text alone', async () => {
        const fetchMock = respond({error: false, msg: 'read'})

        const result = await useFileApi().doAiImport(2, null)

        expect(form(sent(fetchMock).body as FormData)).toEqual([['file', ''], ['text', ''], ['recipe_id', ''], ['ai_provider_id', '2']])
        expect(result.msg).toBe('read')
    })

    it('sends every file and option of an app import and gives its id', async () => {
        const fetchMock = respond({import_id: 11})

        const id = await useFileApi().doAppImport([file, new File(['y'], 'b.zip')], 'PAPRIKA', true, false, false, true)

        const request = sent(fetchMock)
        expect([request.path, request.method, request.headers]).toEqual(['api/import/', 'POST', csrf])
        expect(form(request.body as FormData)).toEqual([['type', 'PAPRIKA'], ['duplicates', 'true'], ['meal_plans', 'false'], ['shopping_lists', 'false'],
            ['nutrition_per_serving', 'true'], ['files', 'a.jpg'], ['files', 'b.zip']])
        expect(id).toBe(11)
    })

    it('imports meal plans and shopping lists, per recipe, unless told otherwise', async () => {
        const fetchMock = respond({import_id: 4})

        const id = await useFileApi().doAppImport([], 'PAPRIKA', false)

        expect(form(sent(fetchMock).body as FormData)).toEqual(
            [['type', 'PAPRIKA'], ['duplicates', 'false'], ['meal_plans', 'true'], ['shopping_lists', 'true'], ['nutrition_per_serving', 'false']])
        expect(id).toBe(4)
    })

    type Api = ReturnType<typeof useFileApi>
    const calls: [string, (api: Api) => Promise<unknown>][] = [
        ['createOrUpdateUserFile', api => api.createOrUpdateUserFile('n', file)],
        ['updateUserFileCropData', api => api.updateUserFileCropData(5, crop)],
        ['createRecipeImage', api => api.createRecipeImage(3, file)],
        ['patchRecipeImage', api => api.patchRecipeImage(8, {order: 1})],
        ['deleteRecipeImage', api => api.deleteRecipeImage(8)],
        ['createRecipeImageFromUrl', api => api.createRecipeImageFromUrl(3, 'u')],
        ['scrapeSourceImages', api => api.scrapeSourceImages('u')],
    ]

    it.each(calls)('%s is loading while it runs, then rejects a refusal and stops loading', async (_name, call) => {
        respond({}, false, 403)
        const api = useFileApi()

        const running = call(api)
        expect(api.fileApiLoading.value).toBe(true)
        const error = await running.then(() => null, e => e)

        expect(error).toBeInstanceOf(ResponseError)
        expect(error.response.status).toBe(403)
        expect(api.fileApiLoading.value).toBe(false)
    })

    const imports: [string, (api: Api) => Promise<unknown>][] = [
        ['doAiImport', api => api.doAiImport(2, null)],
        ['doAppImport', api => api.doAppImport([], 'PAPRIKA', false)],
    ]

    it.each(imports)('%s is loading while it runs and stops when the request fails', async (_name, call) => {
        global.fetch = vi.fn().mockRejectedValue(new Error('offline'))
        const api = useFileApi()

        const running = call(api)
        expect(api.fileApiLoading.value).toBe(true)
        await expect(running).rejects.toThrow('offline')

        expect(api.fileApiLoading.value).toBe(false)
    })

    describe('a refused request', () => {
        const refused = () => global.fetch = vi.fn().mockResolvedValue({ok: false, status: 400, json: () => Promise.resolve({error: true, msg: 'no', import_id: 4})})
        const file = new File(['x'], 'a.jpg')

        it.each([
            ['createOrUpdateUserFile', ['n', file]],
            ['updateUserFileCropData', [1, {}]],
            ['createRecipeImage', [1, file]],
            ['patchRecipeImage', [1, {}]],
            ['deleteRecipeImage', [1]],
            ['createRecipeImageFromUrl', [1, 'http://x']],
            ['scrapeSourceImages', ['http://x']],
        ] as const)('%s throws a ResponseError and stops loading', async (name, args) => {
            refused()
            const api = useFileApi()

            const request = (api[name] as any)(...args)
            expect(api.fileApiLoading.value).toBe(true)
            await expect(request).rejects.toBeInstanceOf(ResponseError)
            expect(api.fileApiLoading.value).toBe(false)
        })

        // the two imports hand the answer on whatever its status: the pages read the error out of it
        it('is handed on by the imports', async () => {
            refused()
            const api = useFileApi()

            expect(await api.doAiImport(1, null, 'text')).toMatchObject({error: true, msg: 'no'})
            expect(await api.doAppImport([file], 'SAFFRON', false)).toBe(4)
            expect(api.fileApiLoading.value).toBe(false)
        })
    })
})
