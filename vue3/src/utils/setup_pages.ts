export interface SetupState {
    initCompleted: boolean
    spaceSetupCompleted: boolean
    householdSetupCompleted: boolean
    createdById?: number
    userId?: number
    hasHousehold: boolean
}

/**
 * The setup page the start page sends someone to, or null. Only the person who created the space is sent, the welcome page first and
 * then, once the space is set up, the household page if they are in no household and have not skipped it.
 */
export function setupPageAfterStart(state: SetupState): 'WelcomePage' | 'HouseholdPage' | null {
    if (!state.initCompleted || state.createdById == null || state.createdById !== state.userId) return null
    if (!state.spaceSetupCompleted) return 'WelcomePage'
    if (!state.householdSetupCompleted && !state.hasHousehold) return 'HouseholdPage'
    return null
}
