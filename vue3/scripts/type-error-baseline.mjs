// The type-check gate: `vue-tsc -b --noEmit` may report only the errors in type-errors-baseline.json.
//
// Errors are counted per file and error code, not by line, so editing code above an old error does not fail the gate.
// A new error fails it. An old error that has been fixed fails it too until it is removed from the baseline, so the
// baseline can only shrink. Run it with `yarn typecheck`.
import {spawnSync} from 'node:child_process'
import {readFileSync, realpathSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

const ERROR_LINE = /^(.+?)\((\d+),(\d+)\): error (TS\d+):/
// an error about a project rather than a position, such as a reference that was not built (TS6305) or a file that cannot be read (TS5083)
const PROJECT_ERROR_LINE = /^(?:[^\s(]+: )?error (TS\d+):/

/** vue-tsc output -> {"file TScode": number of distinct positions}. A position printed twice (the app and test projects both
 * check some files) counts once; detail lines under an error are ignored. */
export function countErrors(output) {
    const positions = new Set()
    const counts = {}
    for (const line of output.split('\n')) {
        const match = ERROR_LINE.exec(line)
        if (!match) {
            const project = PROJECT_ERROR_LINE.exec(line)
            if (project) counts[`(project) ${project[1]}`] = (counts[`(project) ${project[1]}`] ?? 0) + 1
            continue
        }
        const [, file, row, column, code] = match
        const position = `${file}(${row},${column}) ${code}`
        if (positions.has(position)) continue
        positions.add(position)
        const key = `${file} ${code}`
        counts[key] = (counts[key] ?? 0) + 1
    }
    return counts
}

/** -> {added: errors not in the baseline, fixed: baseline errors that are gone}, as readable lines. */
export function compareToBaseline(found, baseline) {
    const added = []
    const fixed = []
    for (const key of Object.keys(found).sort()) {
        const extra = found[key] - (baseline[key] ?? 0)
        if (extra > 0) added.push(`${key}: ${extra} new`)
    }
    for (const key of Object.keys(baseline).sort()) {
        const gone = baseline[key] - (found[key] ?? 0)
        if (gone > 0) fixed.push(`${key}: ${gone} fixed, ${found[key] ? 'lower it' : 'remove'} ${found[key] ? 'in' : 'from'} the baseline`)
    }
    return {added, fixed}
}

function main() {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..')
    const baselineFile = join(root, 'type-errors-baseline.json')
    const run = spawnSync('yarn', ['vue-tsc', '-b', '--noEmit', '--pretty', 'false'], {cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024})
    if (run.error) {
        console.error(`could not run vue-tsc: ${run.error.message}`)
        process.exit(1)
    }
    const output = (run.stdout ?? '') + (run.stderr ?? '')
    const found = countErrors(output)
    if (Object.keys(found).length === 0 && run.status !== 0) {
        console.error(`vue-tsc failed without reporting a type error (exit ${run.status}):\n${output}`)
        process.exit(1)
    }
    if (process.argv.includes('--write')) {
        writeFileSync(baselineFile, JSON.stringify(found, null, 2) + '\n')
        console.log(`wrote ${Object.keys(found).length} entries to type-errors-baseline.json`)
        return
    }
    const {added, fixed} = compareToBaseline(found, JSON.parse(readFileSync(baselineFile, 'utf8')))
    if (added.length) console.error(`New type errors (fix them; do not add them to the baseline):\n  ${added.join('\n  ')}\n\n${output}`)
    if (fixed.length) console.error(`Type errors in the baseline that no longer occur (update type-errors-baseline.json, run \`yarn typecheck --write\`):\n  ${fixed.join('\n  ')}`)
    if (added.length || fixed.length) process.exit(1)
    console.log(`type check: ${Object.values(found).reduce((a, b) => a + b, 0)} known errors, none new`)
}

// realpath on both sides, so reaching vue3 through a symlink does not skip the gate and pass
if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) main()
