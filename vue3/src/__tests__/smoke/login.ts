import type {Page} from '@playwright/test'

/** the login the smoke tests use: set SMOKE_USERNAME and SMOKE_PASSWORD in the shell that runs `yarn test:smoke` */
export const smokeLogin = (env: Record<string, string | undefined> = process.env): {username: string; password: string} => {
    const read = (name: string): string => {
        const value = (env[name] ?? '').trim()
        if (!value) throw new Error(`${name} is not set. The smoke tests log in with SMOKE_USERNAME and SMOKE_PASSWORD from the environment.`)
        return value
    }
    return {username: read('SMOKE_USERNAME'), password: read('SMOKE_PASSWORD')}
}

export async function logIn(page: Page): Promise<void> {
    const {username, password} = smokeLogin()
    await page.goto('/accounts/login/')
    await page.getByLabel('Username').fill(username)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', {name: /sign in/i}).click()
}
