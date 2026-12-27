import {describe, expect, it} from 'vitest'
import {smokeLogin} from './smoke/login'

describe('smokeLogin', () => {
    it('reads the username and password from SMOKE_USERNAME and SMOKE_PASSWORD', () => {
        expect(smokeLogin({SMOKE_USERNAME: 'someone', SMOKE_PASSWORD: 'a-secret'})).toEqual({username: 'someone', password: 'a-secret'})
    })

    it.each([
        [{SMOKE_PASSWORD: 'x'}, 'SMOKE_USERNAME'],
        [{SMOKE_USERNAME: 'x'}, 'SMOKE_PASSWORD'],
        [{SMOKE_USERNAME: '', SMOKE_PASSWORD: 'x'}, 'SMOKE_USERNAME'],
        [{SMOKE_USERNAME: 'x', SMOKE_PASSWORD: '  '}, 'SMOKE_PASSWORD'],
    ])('stops and names the missing variable (%j)', (env, name) => {
        expect(() => smokeLogin(env)).toThrow(name)
    })

    it('does not put the password in the error', () => {
        expect(() => smokeLogin({SMOKE_PASSWORD: 'a-secret'})).toThrow(/^(?!.*a-secret)/)
    })
})
