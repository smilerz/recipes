// @vitest-environment node
/**
 * The generator writes only what tests use: a factory nothing imports or calls means factories.generated.ts needs regenerating.
 */
import {describe, expect, it} from 'vitest'
import {readdirSync, readFileSync} from 'node:fs'
import {join, resolve} from 'node:path'

const testsDir = resolve(__dirname)
const generated = readFileSync(join(testsDir, 'factories.generated.ts'), 'utf-8')

describe('factories.generated.ts', () => {
    it('holds no factory that nothing imports or calls', () => {
        const imported = (readdirSync(testsDir, {recursive: true}) as string[])
            .filter(file => file.endsWith('.ts') && file !== 'factories.generated.ts')
            .flatMap(file => [...readFileSync(join(testsDir, file), 'utf-8').matchAll(/import\s*\{([^}]*)\}\s*from\s*['"][^'"]*factories\.generated['"]/g)])
            .flatMap(match => match[1]!.split(',').map(name => name.trim()))
        const used = new Set(imported)
        const bodies = new Map(generated.split('export function ').slice(1).map(block => [block.slice(0, block.indexOf('(')), block.slice(block.indexOf('\n'))]))
        // a used factory keeps the nested ones it calls
        for (const name of used) {
            for (const call of bodies.get(name)?.matchAll(/(make\w+)\(\)/g) ?? []) used.add(call[1]!)
        }

        expect([...bodies.keys()].filter(name => !used.has(name))).toEqual([])
    })
})
