export function countErrors(output: string): Record<string, number>
export function compareToBaseline(found: Record<string, number>, baseline: Record<string, number>): {added: string[], fixed: string[]}
