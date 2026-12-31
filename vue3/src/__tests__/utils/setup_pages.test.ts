/** Which setup page the start page sends someone to: only the person who created the space, once, in order. */
import {describe, it, expect} from 'vitest'
import {setupPageAfterStart, type SetupState} from '@/utils/setup_pages'

const creator: SetupState = {
    initCompleted: true,
    spaceSetupCompleted: true,
    householdSetupCompleted: false,
    createdById: 1,
    userId: 1,
    hasHousehold: false,
}

describe('setupPageAfterStart', () => {
    it('sends a creator whose space is not set up to the welcome page', () => {
        expect(setupPageAfterStart({...creator, spaceSetupCompleted: false})).toBe('WelcomePage')
    })

    it('sends a creator with no household, once the space is set up, to the household page', () => {
        expect(setupPageAfterStart(creator)).toBe('HouseholdPage')
    })

    it.each([
        ['the app has not loaded yet', {initCompleted: false}],
        ['household setup is done', {householdSetupCompleted: true}],
        ['the user already has a household', {hasHousehold: true}],
        ['the user did not create the space', {userId: 2}],
    ])('sends nobody when %s', (_what, change) => {
        expect(setupPageAfterStart({...creator, ...change})).toBeNull()
    })

    it('sends someone who did not create the space nowhere, set up or not', () => {
        expect(setupPageAfterStart({...creator, spaceSetupCompleted: false, userId: 2})).toBeNull()
    })

    it('sends nobody while neither the creator nor the user is known', () => {
        expect(setupPageAfterStart({...creator, createdById: undefined, userId: undefined})).toBeNull()
    })
})
